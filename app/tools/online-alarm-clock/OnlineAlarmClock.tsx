"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type Alarm = { id: string; label: string; date: string; time: string; days: number[]; enabled: boolean };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ALARM_STORAGE_KEY = "toolsab-online-alarms-v1";

function localDateValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function isAlarm(value: unknown): value is Alarm {
  if (!value || typeof value !== "object") return false;
  const alarm = value as Partial<Alarm>;
  return typeof alarm.id === "string"
    && Boolean(alarm.id)
    && typeof alarm.label === "string"
    && isValidDate(alarm.date ?? "")
    && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(alarm.time ?? "")
    && typeof alarm.enabled === "boolean"
    && Array.isArray(alarm.days)
    && alarm.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6);
}

function isOneTimeExpired(alarm: Alarm, now: Date): boolean {
  return !alarm.days.length && new Date(`${alarm.date}T${alarm.time}:00`) <= now;
}

export default function OnlineAlarmClock() {
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [alarmLabel, setAlarmLabel] = useState("Alarm");
  const [alarmTime, setAlarmTime] = useState("08:00");
  const [alarmDate, setAlarmDate] = useState("");
  const [alarmDays, setAlarmDays] = useState<number[]>([]);
  const [ringing, setRinging] = useState<Alarm | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
  const [alarmsLoaded, setAlarmsLoaded] = useState(false);
  const [currentTime, setCurrentTime] = useState<Date | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const ringingRef = useRef(false);
  const audioContext = useRef<AudioContext | null>(null);
  const activeOscillators = useRef<Set<OscillatorNode>>(new Set());
  const soundLoop = useRef<number | null>(null);
  const firedAlarms = useRef<Set<string>>(new Set());
  const snoozeTimers = useRef<Array<{ timer: number; alarmId: string }>>([]);
  const alarmIdCounter = useRef(0);
  const alarmsRef = useRef(alarms);
  const alarmsLoadedRef = useRef(alarmsLoaded);
  alarmsRef.current = alarms;
  alarmsLoadedRef.current = alarmsLoaded;

  const stopAlarmSound = useCallback(() => {
    if (soundLoop.current !== null) {
      window.clearInterval(soundLoop.current);
      soundLoop.current = null;
    }
    activeOscillators.current.forEach((oscillator) => {
      try { oscillator.stop(); } catch { /* The tone may already have ended. */ }
      oscillator.disconnect();
    });
    activeOscillators.current.clear();
  }, []);

  const playAlarmTone = useCallback(() => {
    const context = audioContext.current;
    if (!context || context.state !== "running") return;
    try {
      const start = context.currentTime;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, start);
      oscillator.frequency.setValueAtTime(660, start + 0.32);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.025);
      gain.gain.setValueAtTime(0.16, start + 0.55);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.72);
      oscillator.connect(gain);
      gain.connect(context.destination);
      activeOscillators.current.add(oscillator);
      oscillator.onended = () => {
        activeOscillators.current.delete(oscillator);
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(start + 0.74);
    } catch {
      if (soundLoop.current !== null) {
        window.clearInterval(soundLoop.current);
        soundLoop.current = null;
      }
      setError("The alarm sound could not be played. Re-enable sound from this page and check browser audio settings.");
    }
  }, []);

  const ringAlarm = useCallback((alarm: Alarm) => {
    stopAlarmSound();
    ringingRef.current = true;
    setRinging(alarm);
    if (audioContext.current?.state === "running") {
      setError("");
      soundLoop.current = window.setInterval(playAlarmTone, 1700);
      playAlarmTone();
    } else {
      setError("Alarm triggered, but sound is not enabled. This page is showing a visual alert only; click Enable sound before relying on an audible alarm.");
    }
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(alarm.label || "ToolsAB alarm", { body: `Your local alarm for ${alarm.time} is ringing. This browser page must remain open.` });
      } catch {
        setError((current) => [current, "The desktop notification could not be shown; check browser notification settings."].filter(Boolean).join(" "));
      }
    }
  }, [playAlarmTone, stopAlarmSound]);
  const ringAlarmRef = useRef(ringAlarm);
  ringAlarmRef.current = ringAlarm;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ALARM_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) setAlarms(parsed.filter(isAlarm));
        else setError("Saved alarm data was not in the expected format; no saved alarms were loaded.");
      }
      setNotificationPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    } catch {
      setError("Saved alarms could not be loaded from this browser.");
    } finally {
      setAlarmDate(localDateValue(new Date()));
      setAlarmsLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!alarmsLoaded) return;
    try {
      window.localStorage.setItem(ALARM_STORAGE_KEY, JSON.stringify(alarms));
    } catch {
      setError("Alarms could not be saved. Check your browser storage settings; they may be lost when this page closes.");
    }
  }, [alarms, alarmsLoaded]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = new Date();
      const date = localDateValue(now);
      setCurrentTime(now);
      const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const weekday = now.getDay();
      for (const key of firedAlarms.current) {
        if (!key.endsWith(`:${date}`)) firedAlarms.current.delete(key);
      }
      if (!alarmsLoadedRef.current) return;
      for (const alarm of alarmsRef.current) {
        if (!alarm.enabled) continue;
        if (!alarm.days.length && (alarm.date < date || (alarm.date === date && alarm.time < time))) {
          setAlarms((current) => current.map((item) => item.id === alarm.id ? { ...item, enabled: false } : item));
          setStatus("A one-time alarm passed while this page was inactive. It was marked inactive; no alert was delivered.");
          continue;
        }
        if (alarm.time !== time) continue;
        const appliesToday = alarm.days.length ? alarm.days.includes(weekday) : alarm.date === date;
        const firedKey = `${alarm.id}:${date}`;
        if (!appliesToday || firedAlarms.current.has(firedKey)) continue;
        firedAlarms.current.add(firedKey);
        ringAlarmRef.current(alarm);
        if (!alarm.days.length) {
          setAlarms((current) => current.map((item) => item.id === alarm.id ? { ...item, enabled: false } : item));
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => () => {
    stopAlarmSound();
    ringingRef.current = false;
    snoozeTimers.current.forEach(({ timer }) => window.clearTimeout(timer));
    snoozeTimers.current = [];
    if (audioContext.current) void audioContext.current.close();
  }, [stopAlarmSound]);

  function reset() {
    stopAlarmSound();
    ringingRef.current = false;
    snoozeTimers.current.forEach(({ timer }) => window.clearTimeout(timer));
    snoozeTimers.current = [];
    setAlarmLabel("Alarm");
    setAlarmTime("08:00");
    setAlarmDate(localDateValue(new Date()));
    setAlarmDays([]);
    setRinging(null);
    setError("");
    setStatus("");
  }

  async function enableAlarmSound() {
    try {
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio is not available in this browser. Visual alarms will still work while this page is open.");
      if (!audioContext.current || audioContext.current.state === "closed") {
        audioContext.current = new AudioContextConstructor();
        audioContext.current.addEventListener("statechange", () => {
          if (audioContext.current?.state !== "running" && ringingRef.current) {
            stopAlarmSound();
            setError("The browser suspended alarm audio. The visual alert is still active; check the page and audio settings.");
          }
        });
      }
      await audioContext.current.resume();
      if (audioContext.current.state !== "running") throw new Error("The browser did not enable audio. Check site sound settings or interact with the page again.");
      setStatus("Alarm sound is enabled for this page session. Keep this page open and your device awake.");
      setError("");
      if (ringingRef.current) {
        stopAlarmSound();
        soundLoop.current = window.setInterval(playAlarmTone, 1700);
        playAlarmTone();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not enable alarm sound.");
    }
  }

  async function requestNotification() {
    setError("");
    try {
      if (typeof Notification === "undefined") throw new Error("This browser does not support desktop notifications.");
      if (Notification.permission === "denied") throw new Error("Notifications are blocked for this site. Change the site permission in your browser settings.");
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      setStatus(permission === "granted"
        ? "Desktop notifications are permitted. They are only attempted when an alarm fires while this page is open."
        : "Notification permission was not granted; alarms will remain page-only.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not request notification permission.");
    }
  }

  function addAlarm() {
    setError("");
    setStatus("");
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(alarmTime)) return setError("Choose a valid local alarm time.");
    const scheduleDate = isValidDate(alarmDate) ? alarmDate : localDateValue(new Date());
    if (!alarmDays.length) {
      if (!isValidDate(alarmDate)) return setError("Choose a valid calendar date.");
      const localDateTime = new Date(`${scheduleDate}T${alarmTime}:00`);
      if (Number.isNaN(localDateTime.getTime())
        || localDateTime.getFullYear() !== Number(scheduleDate.slice(0, 4))
        || localDateTime.getMonth() !== Number(scheduleDate.slice(5, 7)) - 1
        || localDateTime.getDate() !== Number(scheduleDate.slice(8, 10))
        || localDateTime.getHours() !== Number(alarmTime.slice(0, 2))
        || localDateTime.getMinutes() !== Number(alarmTime.slice(3, 5))) {
        return setError("That local time does not exist on this date because of a daylight-saving clock change. Choose another time.");
      }
      if (localDateTime <= new Date()) return setError("Choose a future time for a one-time alarm.");
    }
    const alarm: Alarm = {
      id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${++alarmIdCounter.current}`,
      label: alarmLabel.trim() || "Alarm",
      time: alarmTime,
      date: scheduleDate,
      days: [...new Set(alarmDays)].sort(),
      enabled: true,
    };
    setAlarms((current) => [...current, alarm]);
    setStatus(alarmDays.length ? "Weekly alarm added. Keep this page open for it to ring." : "One-time alarm added. Keep this page open for it to ring.");
  }

  function stopRinging() {
    const alarmId = ringing?.id;
    stopAlarmSound();
    ringingRef.current = false;
    setRinging(null);
    snoozeTimers.current = snoozeTimers.current.filter((item) => {
      if (item.alarmId !== alarmId) return true;
      window.clearTimeout(item.timer);
      return false;
    });
    setError("");
    setStatus("Alarm stopped.");
  }

  function snooze() {
    if (!ringing) return;
    const alarm = ringing;
    stopAlarmSound();
    ringingRef.current = false;
    setRinging(null);
    const timer = window.setTimeout(() => {
      snoozeTimers.current = snoozeTimers.current.filter((item) => item.timer !== timer);
      ringAlarmRef.current({ ...alarm, label: `${alarm.label} · Snoozed` });
    }, 5 * 60 * 1000);
    snoozeTimers.current.push({ timer, alarmId: alarm.id });
    setError("");
    setStatus("Snoozed for five minutes. Keep this page open; background tab throttling may delay it.");
  }

  function removeAlarm(alarmId: string) {
    setAlarms((current) => current.filter((item) => item.id !== alarmId));
    snoozeTimers.current = snoozeTimers.current.filter((item) => {
      if (item.alarmId !== alarmId) return true;
      window.clearTimeout(item.timer);
      return false;
    });
    if (ringing?.id === alarmId) {
      stopAlarmSound();
      ringingRef.current = false;
      setRinging(null);
    }
  }

  const soundEnabled = audioContext.current?.state === "running";

  return (
    <ToolShell title="Online Alarm Clock" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">EVERYDAY TOOLKIT · FAST & PRIVATE</span><p>Set a local alarm, manage repeat schedules, and control sound and notifications explicitly.</p></div>
          <span className="suite-local-badge">Schedules saved on this device</span>
        </div>
        <div className="suite-alarm-banner">
          <div><strong>Local browser alarms</strong><p>Alarms only run while this page is open. A suspended tab, closed browser, sleeping device, or blocked sound can delay or prevent delivery.</p></div>
          <span>{currentTime?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) ?? "--:--:--"}</span>
        </div>
        <p className="alarm-permission-status" role="status">Sound: {soundEnabled ? "enabled for this page session" : "not enabled"} · Notifications: {notificationPermission === "unsupported" ? "unsupported" : notificationPermission}</p>
        {ringing && (
          <div className="suite-alarm-ringing" role="alert" aria-live="assertive">
            <div><strong>⏰ {ringing.label}</strong><span>{ringing.time} · alarm is active until stopped or snoozed</span></div>
            <button type="button" className="tool-secondary-button" onClick={stopRinging}>Stop alarm</button>
            <button type="button" className="btn" onClick={snooze}>Snooze 5 min</button>
          </div>
        )}
        <div className="suite-grid alarm-workspace-grid">
          <section className="suite-card">
            <h3>Set an alarm</h3>
            <label className="suite-field"><span>Alarm name</span><input className="tool-input" maxLength={60} value={alarmLabel} onChange={(event) => setAlarmLabel(event.target.value)} /></label>
            <label className="suite-field"><span>Time · your device&apos;s local time</span><input className="tool-input" type="time" value={alarmTime} onChange={(event) => setAlarmTime(event.target.value)} /></label>
            <label className="suite-field"><span>One-time alarm date</span><input className="tool-input" type="date" min={localDateValue(new Date())} value={alarmDate} onChange={(event) => setAlarmDate(event.target.value)} /></label>
            <fieldset className="alarm-weekdays"><legend>Repeat on weekdays <span>(leave all unchecked for one-time)</span></legend><div className="suite-weekday-options">{WEEKDAYS.map((day, index) => <label key={day}><input type="checkbox" checked={alarmDays.includes(index)} onChange={(event) => setAlarmDays((current) => event.target.checked ? [...current, index].sort() : current.filter((value) => value !== index))} />{day}</label>)}</div></fieldset>
            <p className="suite-muted">Select weekdays for a weekly alarm. For a one-time alarm, the chosen date and time must be in the future.</p>
            <div className="suite-actions">
              <button type="button" className="btn" onClick={addAlarm}>Add alarm</button>
              <button type="button" className="tool-secondary-button" onClick={() => void enableAlarmSound()}>{soundEnabled ? "Sound enabled" : "Enable sound"}</button>
              {notificationPermission === "default" && <button type="button" className="tool-secondary-button" onClick={() => void requestNotification()}>Enable notification</button>}
              {notificationPermission === "unsupported" && <span className="suite-muted">Notifications unavailable</span>}
              {notificationPermission === "denied" && <span className="suite-muted">Notifications blocked in browser settings</span>}
            </div>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><h3>Your alarms</h3><span className="suite-muted">{alarms.filter((alarm) => alarm.enabled).length} active</span></div>
            {!alarmsLoaded ? <p className="suite-muted">Loading saved alarms…</p> : alarms.length ? (
              <ul className="suite-alarm-list">{alarms.map((alarm) => (
                <li key={alarm.id}>
                  <div><strong>{alarm.label}</strong><span>{alarm.time} · {alarm.days.length ? `Every ${alarm.days.map((day) => WEEKDAYS[day]).join(", ")}` : alarm.date}{isOneTimeExpired(alarm, currentTime ?? new Date()) ? " · expired" : ""}</span></div>
                  <label className="suite-check"><input type="checkbox" checked={alarm.enabled} disabled={isOneTimeExpired(alarm, currentTime ?? new Date())} onChange={(event) => setAlarms((current) => current.map((item) => item.id === alarm.id ? { ...item, enabled: event.target.checked } : item))} />Active</label>
                  <button type="button" className="tool-secondary-button" aria-label={`Remove alarm ${alarm.label}`} onClick={() => removeAlarm(alarm.id)}>Remove</button>
                </li>
              ))}</ul>
            ) : <p className="suite-muted">No alarms set yet.</p>}
          </section>
        </div>
        {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
      </div>
      <style jsx>{`
        .alarm-workspace-grid{grid-template-columns:minmax(0,.95fr) minmax(0,1.05fr)}
        .alarm-permission-status{margin:0;color:var(--text-muted);font-size:11px}
        .suite-alarm-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 18px;border:1px solid rgba(255,90,31,.18);border-radius:14px;background:linear-gradient(120deg,#fff8f4,#fff)}
        .suite-alarm-banner strong{font-size:13px;color:#172033}
        .suite-alarm-banner p{margin:4px 0 0;color:var(--text-muted);font-size:11px;line-height:1.5}
        .suite-alarm-banner>span{color:var(--accent);font-size:22px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap}
        .suite-alarm-ringing{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:14px;border:1px solid #f2b69d;border-radius:12px;background:#fff3ec}
        .suite-alarm-ringing>div{display:grid;gap:3px;flex:1}
        .suite-alarm-ringing strong{color:#9a3412}
        .suite-alarm-ringing span{font-size:12px}
        .alarm-weekdays{min-width:0;margin:0 0 10px;padding:0;border:0}
        .alarm-weekdays legend{margin-bottom:4px;color:#303b50;font-size:12px;font-weight:700}
        .alarm-weekdays legend span{color:var(--text-muted);font-size:10px;font-weight:400}
        .suite-weekday-options{display:flex;flex-wrap:wrap;gap:7px;margin:8px 0}
        .suite-weekday-options label{display:flex;align-items:center;gap:5px;padding:7px 9px;border:1px solid #e2e7ee;border-radius:9px;font-size:11px}
        .suite-weekday-options input{accent-color:var(--accent)}
        .suite-alarm-list{display:grid;gap:8px;margin:0;padding:0;list-style:none}
        .suite-alarm-list li{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:11px;border:1px solid #e7ebf1;border-radius:11px}
        .suite-alarm-list li>div{display:grid;gap:3px;flex:1;min-width:120px}
        .suite-alarm-list li>div span{color:var(--text-muted);font-size:10px}
        @media(max-width:720px){.alarm-workspace-grid{grid-template-columns:minmax(0,1fr)}}
        @media(max-width:500px){.suite-alarm-banner{align-items:flex-start;flex-direction:column}}
      `}</style>
    </ToolShell>
  );
}
