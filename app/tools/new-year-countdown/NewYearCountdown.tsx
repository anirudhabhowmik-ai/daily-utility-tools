"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import ToolShell from "../ToolShell";

const STORAGE_KEY = "new-year-countdown-v1";
const DAY = 86_400_000;

type Zone = { id: string; label: string };

// A spread of cities, in no particular order; the table below sorts them by who celebrates next.
const ZONES: Zone[] = [
  { id: "Pacific/Kiritimati", label: "Kiritimati" },
  { id: "Pacific/Auckland", label: "Auckland" },
  { id: "Australia/Sydney", label: "Sydney" },
  { id: "Asia/Tokyo", label: "Tokyo" },
  { id: "Asia/Singapore", label: "Singapore" },
  { id: "Asia/Dhaka", label: "Dhaka" },
  { id: "Asia/Kolkata", label: "Kolkata" },
  { id: "Asia/Dubai", label: "Dubai" },
  { id: "Europe/Moscow", label: "Moscow" },
  { id: "Africa/Cairo", label: "Cairo" },
  { id: "Europe/Paris", label: "Paris" },
  { id: "Europe/London", label: "London" },
  { id: "America/Sao_Paulo", label: "São Paulo" },
  { id: "America/New_York", label: "New York" },
  { id: "America/Chicago", label: "Chicago" },
  { id: "America/Denver", label: "Denver" },
  { id: "America/Los_Angeles", label: "Los Angeles" },
  { id: "America/Anchorage", label: "Anchorage" },
  { id: "Pacific/Honolulu", label: "Honolulu" },
  { id: "Pacific/Pago_Pago", label: "Pago Pago" },
];

const REMINDERS = [
  { value: "-1", label: "No alert" },
  { value: "0", label: "At midnight" },
  { value: "15", label: "15 minutes before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];

// ---------- Time zone helpers (no libraries) ----------

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string) {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      });
    } catch {
      formatter = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    }
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function zoneParts(ms: number, timeZone: string) {
  const out = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 };
  for (const part of getFormatter(timeZone).formatToParts(new Date(ms))) {
    if (part.type in out) (out as Record<string, number>)[part.type] = Number(part.value);
  }
  return out;
}

/** Offset of the zone from UTC at a given instant, in milliseconds. */
function zoneOffset(ms: number, timeZone: string) {
  const p = zoneParts(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The exact instant when it is January 1, 00:00:00 of `year` on the wall clock of `timeZone`. */
function midnightInZone(year: number, timeZone: string) {
  const guess = Date.UTC(year, 0, 1);
  const first = zoneOffset(guess, timeZone);
  let result = guess - first;
  const second = zoneOffset(result, timeZone);
  if (second !== first) result = guess - second;
  return result;
}

function offsetLabel(ms: number, timeZone: string) {
  const minutes = Math.round(zoneOffset(ms, timeZone) / 60000);
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

type View = {
  year: number;
  targetYear: number;
  target: number;
  start: number;
  diff: number;
  celebrating: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

function computeView(now: number, timeZone: string): View {
  const p = zoneParts(now, timeZone);
  const year = p.year;
  const target = midnightInZone(year + 1, timeZone);
  const start = midnightInZone(year, timeZone);
  const diff = Math.max(0, target - now);
  const total = Math.ceil(diff / 1000);
  return {
    year,
    targetYear: year + 1,
    target,
    start,
    diff,
    celebrating: p.month === 1 && p.day === 1,
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

// ---------- Small utilities ----------

const pad = (value: number) => String(value).padStart(2, "0");

function compact(diff: number) {
  const total = Math.ceil(diff / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${pad(s)}s`;
  return `${m}m ${pad(s)}s`;
}

function icsStamp(ms: number) {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function icsEscape(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\r?\n/g, "\\n");
}

function Icon({ name }: { name: "copy" | "calendar" | "share" | "expand" | "collapse" }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": true } as const;
  switch (name) {
    case "copy":
      return <svg {...common}><path d="M8 3h10a2 2 0 0 1 2 2v12h-2V5H8V3Zm-3 4h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" /></svg>;
    case "calendar":
      return <svg {...common}><path d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V2Zm-2 8v9h14v-9H5Z" /></svg>;
    case "share":
      return <svg {...common}><path d="M18 3a3 3 0 1 1-2.8 4.06L9.9 9.9a3 3 0 0 1 0 4.2l5.3 2.84A3 3 0 1 1 14.3 18.7L9 15.9a3 3 0 1 1 0-7.8l5.3-2.8A3 3 0 0 1 18 3Z" /></svg>;
    case "expand":
      return <svg {...common}><path d="M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z" /></svg>;
    case "collapse":
      return <svg {...common}><path d="M8 4h2v6H4V8h4V4Zm6 0h2v4h4v2h-6V4ZM4 14h6v6H8v-4H4v-2Zm10 0h6v2h-4v4h-2v-6Z" /></svg>;
  }
}

const CONFETTI = Array.from({ length: 40 }, (_, i) => {
  const seed = Math.sin(i * 12.9898) * 43758.5453;
  const r = seed - Math.floor(seed);
  return { left: (i * 97) % 100, delay: (r * 1.6).toFixed(2), duration: (3 + r * 2.5).toFixed(2), hue: i % 3, drift: Math.round((r - 0.5) * 120) };
});

export default function NewYearCountdown() {
  const [now, setNow] = useState<number | null>(null);
  const [zoneId, setZoneId] = useState("device");
  const [deviceZone, setDeviceZone] = useState("UTC");
  const [reminder, setReminder] = useState("60");
  const [message, setMessage] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const stageRef = useRef<HTMLElement | null>(null);

  // Setup: device time zone, saved choices, capability checks.
  useEffect(() => {
    try {
      setDeviceZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    } catch {
      setDeviceZone("UTC");
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { zoneId?: unknown; reminder?: unknown };
        if (typeof saved.zoneId === "string" && (saved.zoneId === "device" || ZONES.some((zone) => zone.id === saved.zoneId))) setZoneId(saved.zoneId);
        if (typeof saved.reminder === "string" && REMINDERS.some((item) => item.value === saved.reminder)) setReminder(saved.reminder);
      }
    } catch {
      /* ignore unreadable storage */
    }
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    setCanShare(typeof navigator.share === "function");
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ zoneId, reminder }));
    } catch {
      /* ignore */
    }
  }, [zoneId, reminder, loaded]);

  // Clock: re-aligns to each real second, so it never drifts and catches up after the tab sleeps.
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(Date.now());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 10);
    };
    tick();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        window.clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current && stageRef.current !== null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 3500);
    return () => window.clearTimeout(timer);
  }, [message]);

  const timeZone = zoneId === "device" ? deviceZone : zoneId;
  const zoneName = zoneId === "device" ? "your time zone" : ZONES.find((zone) => zone.id === zoneId)?.label ?? zoneId;

  const view = useMemo(() => (now === null ? null : computeView(now, timeZone)), [now, timeZone]);

  const rows = useMemo(() => {
    if (now === null) return [];
    return ZONES.map((zone) => {
      const v = computeView(now, zone.id);
      return { zone, view: v, offset: offsetLabel(now, zone.id) };
    }).sort((a, b) => a.view.diff - b.view.diff);
  }, [now]);

  const offsets = useMemo(() => {
    if (!loaded) return new Map<string, string>();
    const base = Date.now();
    return new Map(ZONES.map((zone) => [zone.id, offsetLabel(base, zone.id)] as const));
  }, [loaded]);

  const yearLength = view ? Math.round((view.target - view.start) / DAY) : 365;
  const dayOfYear = view && now !== null ? Math.min(yearLength, Math.floor((now - view.start) / DAY) + 1) : 0;
  const progress = view && now !== null ? Math.min(100, Math.max(0, ((now - view.start) / (view.target - view.start)) * 100)) : 0;

  const yourClock = useMemo(() => {
    if (!view || zoneId === "device") return "";
    try {
      return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: deviceZone }).format(new Date(view.target));
    } catch {
      return "";
    }
  }, [view, zoneId, deviceZone]);

  const summary = view
    ? `${view.days} days, ${view.hours} hours, ${view.minutes} minutes and ${view.seconds} seconds until ${view.targetYear}${zoneId === "device" ? "" : ` in ${zoneName}`}.`
    : "";

  async function copy() {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(summary);
      setMessage("Countdown copied.");
    } catch {
      setMessage("Copy is unavailable in this browser.");
    }
  }

  async function share() {
    if (!summary) return;
    try {
      await navigator.share({ title: `Countdown to ${view?.targetYear}`, text: summary });
    } catch (error) {
      if ((error as DOMException)?.name !== "AbortError") setMessage("Sharing is unavailable right now.");
    }
  }

  function downloadReminder() {
    if (!view) return;
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ToolsAB//New Year Countdown//EN",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:new-year-${view.targetYear}-${timeZone.replace(/[^A-Za-z0-9]/g, "-")}@toolsab.com`,
      `DTSTAMP:${icsStamp(Date.now())}`,
      `DTSTART:${icsStamp(view.target)}`,
      `DTEND:${icsStamp(view.target + 15 * 60 * 1000)}`,
      `SUMMARY:${icsEscape(`Welcome ${view.targetYear}`)}`,
      `DESCRIPTION:${icsEscape(`New Year midnight in ${zoneId === "device" ? `your device time zone (${deviceZone})` : `${zoneName} (${timeZone})`}.`)}`,
    ];
    if (reminder !== "-1") {
      const minutes = Number(reminder);
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(`Welcome ${view.targetYear}`)}`, minutes === 0 ? "TRIGGER:PT0S" : `TRIGGER:-PT${minutes}M`, "END:VALARM");
    }
    lines.push("END:VEVENT", "END:VCALENDAR");
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `new-year-${view.targetYear}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Calendar reminder downloaded.");
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch {
      setMessage("Full screen is not available here.");
    }
  }

  function reset() {
    setZoneId("device");
    setReminder("60");
    setMessage("");
    setNow(Date.now());
  }

  const units = view
    ? [
        { label: "Days", value: String(view.days) },
        { label: "Hours", value: pad(view.hours) },
        { label: "Minutes", value: pad(view.minutes) },
        { label: "Seconds", value: pad(view.seconds) },
      ]
    : [];

  const stats = view
    ? [
        { label: "Weeks left", value: (view.diff / (7 * DAY)).toFixed(1) },
        { label: "Hours left", value: Math.ceil(view.diff / 3_600_000).toLocaleString() },
        { label: "Minutes left", value: Math.ceil(view.diff / 60_000).toLocaleString() },
        { label: "Seconds left", value: Math.ceil(view.diff / 1000).toLocaleString() },
      ]
    : [];

  return (
    <ToolShell title="New Year Countdown" onReset={reset} wide>
      <div className="nyc">
        <header className="nyc-head">
          <div>
            <h2>Count down to midnight</h2>
            <p>Watch the countdown to January 1 in your own time zone, or in any city on the list, and see who celebrates next.</p>
          </div>
          <span className="nyc-badge">Runs on your device clock</span>
        </header>

        <section ref={stageRef} className={`nyc-stage ${view?.celebrating ? "is-party" : ""}`} aria-label="Countdown">
          {view?.celebrating && (
            <div className="nyc-confetti" aria-hidden="true">
              {CONFETTI.map((piece, index) => (
                <i
                  key={index}
                  className={`c${piece.hue}`}
                  style={{ left: `${piece.left}%`, animationDelay: `${piece.delay}s`, animationDuration: `${piece.duration}s`, "--drift": `${piece.drift}px` } as CSSProperties}
                />
              ))}
            </div>
          )}

          <div className="nyc-stage-top">
            {view ? (
              <div>
                <h3>{view.celebrating ? `Happy New Year ${view.year}!` : `Time until ${view.targetYear}`}</h3>
                <p className="nyc-sub">
                  {view.celebrating ? `Next countdown: ${view.targetYear}, ` : ""}
                  {zoneId === "device" ? `in your time zone (${deviceZone.replace(/_/g, " ")})` : `in ${zoneName}`}
                </p>
              </div>
            ) : (
              <h3>Preparing countdown…</h3>
            )}
            {canFullscreen && (
              <button type="button" className="nyc-icon-btn" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? "Exit full screen" : "Show full screen"} title={fullscreen ? "Exit full screen" : "Show full screen"}>
                <Icon name={fullscreen ? "collapse" : "expand"} />
              </button>
            )}
          </div>

          {view ? (
            <>
              <div className="nyc-clock" role="timer" aria-live="off" aria-label={summary}>
                {units.map((unit) => (
                  <div className="nyc-unit" key={unit.label}>
                    <strong>{unit.value}</strong>
                    <span>{unit.label}</span>
                  </div>
                ))}
              </div>

              <div className="nyc-year">
                <div className="nyc-year-text">
                  <span>{view.year} is {Math.round(progress)}% over</span>
                  <span>Day {dayOfYear} of {yearLength}</span>
                </div>
                <div className="nyc-track" role="progressbar" aria-label={`Progress through ${view.year}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
                  <span style={{ width: `${progress}%` }} />
                </div>
              </div>
            </>
          ) : (
            <p className="nyc-sub">The countdown will appear momentarily.</p>
          )}
        </section>

        <div className="nyc-layout">
          <section className="nyc-card" aria-label="Options">
            <h3>Choose a time zone</h3>
            <div className="nyc-field">
              <label htmlFor="nyc-zone">Count down in</label>
              <select id="nyc-zone" value={zoneId} onChange={(event) => setZoneId(event.target.value)}>
                <option value="device">Your device ({deviceZone.replace(/_/g, " ")})</option>
                {ZONES.map((zone) => (
                  <option key={zone.id} value={zone.id}>{zone.label} ({offsets.get(zone.id) ?? ""})</option>
                ))}
              </select>
            </div>
            {view && (
              <p className="nyc-note">
                Target: January 1, {view.targetYear}, 12:00 AM {zoneId === "device" ? "on this device" : `in ${zoneName}`}.
                {yourClock ? ` That is ${yourClock} on your clock.` : ""}
              </p>
            )}

            <div className="nyc-stats">
              {stats.map((stat) => (
                <div key={stat.label}>
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                </div>
              ))}
            </div>

            <h3>Share or save</h3>
            <div className="nyc-field">
              <label htmlFor="nyc-reminder">Calendar alert</label>
              <select id="nyc-reminder" value={reminder} onChange={(event) => setReminder(event.target.value)}>
                {REMINDERS.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
            <div className="nyc-actions">
              <button type="button" className="nyc-btn" disabled={!view} onClick={() => void copy()}><Icon name="copy" />Copy countdown</button>
              <button type="button" className="nyc-btn is-primary" disabled={!view} onClick={downloadReminder}><Icon name="calendar" />Add to calendar</button>
              {canShare && <button type="button" className="nyc-btn" disabled={!view} onClick={() => void share()}><Icon name="share" />Share</button>}
            </div>
            <p role="status" aria-live="polite" className="nyc-message">{message}</p>
          </section>

          <section className="nyc-card" aria-label="Cities">
            <h3>Who celebrates next</h3>
            <p className="nyc-note">Sorted by the next midnight. Select a city to count down to its New Year.</p>
            <ul className="nyc-rows">
              {rows.map(({ zone, view: v, offset }) => (
                <li key={zone.id}>
                  <button type="button" className={`nyc-row ${zoneId === zone.id ? "is-on" : ""}`} aria-pressed={zoneId === zone.id} onClick={() => setZoneId(zone.id)}>
                    <span className="nyc-city">{zone.label}<small>{offset}</small></span>
                    <span className={`nyc-eta ${v.celebrating ? "is-done" : ""}`}>{v.celebrating ? `Happy ${v.year}` : compact(v.diff)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <style jsx global>{`
          .nyc {
            --bg: #0c1022;
            --panel: #151a38;
            --raised: #1e2447;
            --line: #2a3265;
            --ink: #f5f6ff;
            --muted: #a3acd9;
            --accent: #ff5a1f;
            --accent-strong: #e64a14;
            --accent-ink: #ffffff;
            --gold: #ffcf70;
            display: grid;
            gap: 24px;
            padding: 32px;
            color: var(--ink);
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 28px;
            box-shadow: 0 40px 80px -48px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.05);
            font-family: inherit;
            line-height: 1.5;
          }
          .nyc *,
          .nyc *::before,
          .nyc *::after {
            box-sizing: border-box;
          }
          .nyc-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
          }
          .nyc-head h2 {
            margin: 0 0 4px;
            font-size: 1.5rem;
            line-height: 1.2;
            letter-spacing: -0.01em;
            color: var(--ink);
          }
          .nyc-head p {
            margin: 0;
            max-width: 62ch;
            color: var(--muted);
          }
          .nyc-badge {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 7px 14px;
            color: var(--muted);
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 999px;
            font-size: 0.85rem;
            white-space: nowrap;
          }
          .nyc-badge::before {
            content: "";
            width: 7px;
            height: 7px;
            background: var(--accent);
            border-radius: 50%;
            box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.22);
          }
          .nyc-stage {
            position: relative;
            display: grid;
            gap: 28px;
            padding: 32px;
            overflow: hidden;
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 22px;
            box-shadow: 0 24px 48px -32px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.05);
          }
          .nyc-stage.is-party {
            border-color: var(--gold);
          }
          .nyc-stage:fullscreen {
            align-content: center;
            padding: clamp(24px, 6vw, 80px);
            background: var(--bg);
            border: 0;
            border-radius: 0;
          }
          .nyc-stage:-webkit-full-screen {
            align-content: center;
            padding: clamp(24px, 6vw, 80px);
            background: var(--bg);
            border: 0;
            border-radius: 0;
          }
          .nyc-stage-top {
            position: relative;
            z-index: 1;
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 12px;
          }
          .nyc-stage h3 {
            margin: 0;
            font-size: 1.25rem;
            color: var(--ink);
          }
          .nyc-stage.is-party h3 {
            color: var(--gold);
          }
          .nyc-sub {
            margin: 2px 0 0;
            color: var(--muted);
            font-size: 0.95rem;
          }
          .nyc-clock {
            position: relative;
            z-index: 1;
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 12px;
          }
          .nyc-unit {
            display: grid;
            gap: 6px;
            padding: 26px 8px 18px;
            text-align: center;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 16px;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
          }
          .nyc-unit:last-child {
            border-color: rgba(255, 90, 31, 0.5);
          }
          .nyc-unit strong {
            font-size: clamp(2.25rem, 8vw, 5.5rem);
            font-weight: 700;
            line-height: 1;
            letter-spacing: -0.02em;
            font-variant-numeric: tabular-nums;
            color: var(--ink);
          }
          .nyc-unit:last-child strong {
            color: var(--accent);
          }
          .nyc-unit span {
            color: var(--muted);
            font-size: 0.9rem;
          }
          .nyc-year {
            position: relative;
            z-index: 1;
            display: grid;
            gap: 8px;
          }
          .nyc-year-text {
            display: flex;
            justify-content: space-between;
            gap: 8px;
            color: var(--muted);
            font-size: 0.9rem;
            font-variant-numeric: tabular-nums;
          }
          .nyc-track {
            height: 10px;
            overflow: hidden;
            background: var(--raised);
            border-radius: 999px;
          }
          .nyc-track span {
            display: block;
            height: 100%;
            background: var(--accent);
            border-radius: inherit;
            box-shadow: 0 0 14px rgba(255, 90, 31, 0.6);
          }
          .nyc-layout {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 20px;
            align-items: start;
          }
          .nyc-card {
            display: grid;
            gap: 16px;
            padding: 24px;
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 20px;
            box-shadow: 0 24px 48px -32px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.05);
          }
          .nyc-card h3 {
            margin: 0;
            font-size: 1.05rem;
            color: var(--ink);
          }
          .nyc-card h3:not(:first-child) {
            margin-top: 6px;
            padding-top: 16px;
            border-top: 1px solid var(--line);
          }
          .nyc-field {
            display: grid;
            gap: 6px;
          }
          .nyc-field label {
            color: var(--muted);
            font-size: 0.875rem;
          }
          .nyc select {
            width: 100%;
            height: 46px;
            padding: 0 40px 0 14px;
            color: var(--ink);
            background-color: var(--bg);
            background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23a3acd9' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'><path d='M6 9l6 6 6-6'/></svg>");
            background-repeat: no-repeat;
            background-position: right 14px center;
            border: 1px solid var(--line);
            border-radius: 12px;
            font: inherit;
            appearance: none;
            -webkit-appearance: none;
          }
          .nyc-note {
            margin: 0;
            color: var(--muted);
            font-size: 0.875rem;
          }
          .nyc-stats {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
          }
          .nyc-stats div {
            display: grid;
            gap: 2px;
            padding: 12px 14px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 12px;
          }
          .nyc-stats strong {
            font-size: 1.15rem;
            font-variant-numeric: tabular-nums;
            overflow-wrap: anywhere;
          }
          .nyc-stats span {
            color: var(--muted);
            font-size: 0.8rem;
          }
          .nyc-actions {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
            gap: 10px;
          }
          .nyc button {
            font: inherit;
            cursor: pointer;
          }
          .nyc button:disabled {
            opacity: 0.45;
            cursor: not-allowed;
          }
          .nyc-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            min-height: 46px;
            padding: 0 18px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 12px;
            font-weight: 600;
            transition: background 0.15s, border-color 0.15s;
          }
          .nyc-btn.is-primary {
            color: var(--accent-ink);
            background: var(--accent);
            border-color: var(--accent);
            box-shadow: 0 10px 24px -10px rgba(255, 90, 31, 0.7);
          }
          .nyc-btn.is-primary:not(:disabled):hover {
            background: var(--accent-strong);
            border-color: var(--accent-strong);
          }
          .nyc-btn:not(:disabled):hover {
            background: #272e5a;
            border-color: var(--muted);
          }
          .nyc-icon-btn {
            display: inline-grid;
            flex: none;
            place-items: center;
            width: 42px;
            height: 42px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 12px;
          }
          .nyc-icon-btn:hover {
            border-color: var(--muted);
          }
          .nyc-message {
            min-height: 1.5em;
            margin: 0;
            color: var(--accent);
            font-size: 0.9rem;
          }
          .nyc-rows {
            display: grid;
            gap: 6px;
            max-height: 460px;
            margin: 0;
            padding: 0;
            overflow-y: auto;
            list-style: none;
          }
          .nyc-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            width: 100%;
            padding: 12px 16px;
            color: var(--ink);
            text-align: left;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 12px;
            transition: background 0.15s, border-color 0.15s;
          }
          .nyc-row:hover {
            background: var(--raised);
            border-color: var(--muted);
          }
          .nyc-row.is-on {
            background: rgba(255, 90, 31, 0.12);
            border-color: var(--accent);
          }
          .nyc-city {
            display: grid;
          }
          .nyc-city small {
            color: var(--muted);
            font-size: 0.78rem;
          }
          .nyc-eta {
            font-variant-numeric: tabular-nums;
            white-space: nowrap;
          }
          .nyc-eta.is-done {
            color: var(--gold);
            font-weight: 600;
          }
          .nyc-confetti {
            position: absolute;
            inset: 0;
            overflow: hidden;
            pointer-events: none;
          }
          .nyc-confetti i {
            position: absolute;
            top: -16px;
            width: 8px;
            height: 14px;
            border-radius: 2px;
            opacity: 0;
            animation-name: nyc-fall;
            animation-timing-function: ease-in;
            animation-fill-mode: forwards;
          }
          .nyc-confetti .c0 {
            background: var(--accent);
          }
          .nyc-confetti .c1 {
            background: var(--gold);
          }
          .nyc-confetti .c2 {
            background: #ff8fa3;
          }
          @keyframes nyc-fall {
            0% {
              opacity: 1;
              transform: translate(0, 0) rotate(0deg);
            }
            100% {
              opacity: 0;
              transform: translate(var(--drift), 420px) rotate(540deg);
            }
          }
          .nyc button:focus-visible,
          .nyc select:focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
          }
          @media (max-width: 860px) {
            .nyc {
              padding: 16px;
            }
            .nyc-stage {
              padding: 18px;
            }
            .nyc-layout {
              grid-template-columns: 1fr;
            }
          }
          @media (max-width: 480px) {
            .nyc-clock {
              grid-template-columns: repeat(2, minmax(0, 1fr));
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .nyc-confetti {
              display: none;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}