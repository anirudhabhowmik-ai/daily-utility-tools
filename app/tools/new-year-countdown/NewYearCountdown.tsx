"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Remaining = { year: number; days: number; hours: number; minutes: number; seconds: number };
const getRemaining = (now: Date): Remaining => {
  const year = now.getFullYear() + 1;
  const difference = Math.max(0, new Date(year, 0, 1, 0, 0, 0, 0).getTime() - now.getTime());
  const totalSeconds = Math.floor(difference / 1000);
  return { year, days: Math.floor(totalSeconds / 86400), hours: Math.floor(totalSeconds % 86400 / 3600), minutes: Math.floor(totalSeconds % 3600 / 60), seconds: totalSeconds % 60 };
};
const pad = (value: number) => String(value).padStart(2, "0");

export default function NewYearCountdown() {
  const [remaining, setRemaining] = useState<Remaining | null>(null);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    const update = () => setRemaining(getRemaining(new Date()));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const reset = () => { setRemaining(getRemaining(new Date())); setCopied(""); };
  const copy = async () => {
    if (!remaining) return;
    try {
      await navigator.clipboard.writeText(`${remaining.days} days, ${remaining.hours} hours, ${remaining.minutes} minutes, and ${remaining.seconds} seconds until ${remaining.year}.`);
      setCopied("Countdown copied.");
    } catch { setCopied("Copy is unavailable in this browser."); }
  };
  const addCalendarReminder = () => {
    if (!remaining) return;
    const target = new Date(remaining.year, 0, 1, 0, 0, 0);
    const end = new Date(target.getTime() + 5 * 60 * 1000);
    const formatDate = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const escapeText = (value: string) => value.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\r?\n/g, "\\n");
    const event = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ToolsAB//New Year Countdown//EN",
      "BEGIN:VEVENT",
      `UID:new-year-${remaining.year}@toolsab.com`,
      `DTSTAMP:${formatDate(new Date())}`,
      `DTSTART:${formatDate(target)}`,
      `DTEND:${formatDate(end)}`,
      `SUMMARY:${escapeText(`Welcome ${remaining.year}`)}`,
      "DESCRIPTION:New Year midnight in your device local time zone.",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([event], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `new-year-${remaining.year}.ics`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCopied("Calendar reminder downloaded.");
  };
  return <ToolShell title="New Year Countdown" onReset={reset} wide><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">NEW YEAR COUNTDOWN · LOCAL CLOCK</span><p>Count down to midnight on January 1 in your device’s local time zone.</p></div><span className="suite-local-badge">Updates every second</span></div>
    <section className="suite-card" aria-label="Time remaining" role="timer" aria-live="off"><h3>{remaining ? `Time until ${remaining.year}` : "Preparing countdown…"}</h3>
      {remaining ? <div className="suite-age-hero"><strong>{remaining.days}</strong><span>days&nbsp; {pad(remaining.hours)}:{pad(remaining.minutes)}:{pad(remaining.seconds)}<br />hours · minutes · seconds</span></div> : <p className="suite-muted">The countdown will appear momentarily.</p>}
      <p className="suite-muted">Target: January 1 at 12:00 AM, using the time zone configured on this device. The display recalculates from the local clock.</p>
      <div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!remaining} onClick={() => void copy()}>Copy countdown</button><button className="tool-secondary-button" type="button" disabled={!remaining} onClick={addCalendarReminder}>Add calendar reminder</button></div>{copied && <p className="suite-message" role="status">{copied}</p>}
    </section>
  </div></ToolShell>;
}
