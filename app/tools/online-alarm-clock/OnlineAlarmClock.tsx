"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────────── Engine (pure logic) ───────────────────────────── */

type SoundId = "classic" | "digital" | "chime" | "pulse";
type Alarm = {
  id: string;
  label: string;
  date: string;
  time: string;
  days: number[];
  enabled: boolean;
  sound: SoundId;
  snoozeMinutes: number;
  nextAt: number | null;
  snoozeAt: number | null;
};
type Ring = { key: string; alarm: Alarm };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STORAGE_KEY = "toolsab-online-alarms-v2";
const LEGACY_KEY = "toolsab-online-alarms-v1";
const PREFS_KEY = "toolsab-online-alarms-prefs";
const GRACE = 5 * 60 * 1000; // a late alarm still rings within this window
const AUTO_SILENCE = 10 * 60 * 1000;
const MAX_ALARMS = 50;
const SOUNDS: { id: SoundId; name: string; wave: OscillatorType; notes: number[]; step: number }[] = [
  { id: "classic", name: "Classic", wave: "sine", notes: [880, 660, 880, 660], step: 0.28 },
  { id: "digital", name: "Digital beep", wave: "square", notes: [1046, 0, 1046, 0, 1046, 0, 1046], step: 0.11 },
  { id: "chime", name: "Soft chime", wave: "triangle", notes: [523, 659, 784, 1046], step: 0.3 },
  { id: "pulse", name: "Urgent pulse", wave: "sawtooth", notes: [740, 988, 740, 988, 740, 988], step: 0.15 },
];

const pad = (n: number) => String(n).padStart(2, "0");
const dateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

function atLocal(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
}

function isDate(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && dateValue(atLocal(v, "12:00")) === v;
}

/** First time strictly after `after` at which the alarm should ring. */
function nextOccurrence(alarm: Pick<Alarm, "date" | "time" | "days">, after: number): number | null {
  if (!alarm.days.length) {
    const t = atLocal(alarm.date, alarm.time).getTime();
    return t > after ? t : null;
  }
  const base = new Date(after);
  for (let i = 0; i <= 8; i++) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, 12);
    if (!alarm.days.includes(day.getDay())) continue;
    // A time skipped by a daylight-saving change rolls forward instead of being lost.
    const t = atLocal(dateValue(day), alarm.time).getTime();
    if (t > after) return t;
  }
  return null;
}

/** Advances every alarm to `now`. Safe to call at any frequency, including after sleep. */
function advance(alarms: Alarm[], now: number): { alarms: Alarm[]; due: Alarm[]; missed: Alarm[]; changed: boolean } {
  const due: Alarm[] = [];
  const missed: Alarm[] = [];
  let changed = false;
  const next = alarms.map((original) => {
    let alarm = original;
    let ring = false;
    let late = false;
    if (alarm.snoozeAt !== null && alarm.snoozeAt <= now) {
      if (now - alarm.snoozeAt <= GRACE) ring = true; else late = true;
      alarm = { ...alarm, snoozeAt: null };
    }
    if (alarm.enabled && alarm.nextAt !== null && alarm.nextAt <= now) {
      const recent = alarm.days.length ? nextOccurrence(alarm, Math.max(alarm.nextAt - 1, now - GRACE - 1)) : alarm.nextAt;
      if (recent !== null && recent <= now && now - recent <= GRACE) ring = true; else late = true;
      const following = alarm.days.length ? nextOccurrence(alarm, now) : null;
      alarm = { ...alarm, nextAt: following, enabled: following !== null };
    }
    if (alarm !== original) changed = true;
    if (ring) due.push(alarm);
    else if (late) missed.push(alarm);
    return alarm;
  });
  return { alarms: next, due, missed, changed };
}

function arm(alarm: Alarm, now: number): Alarm {
  const nextAt = nextOccurrence(alarm, now);
  return { ...alarm, enabled: nextAt !== null, nextAt, snoozeAt: null };
}

function isQuick(a: Alarm): boolean {
  if (a.days.length || a.nextAt === null) return false;
  const offset = a.nextAt - atLocal(a.date, a.time).getTime();
  return offset >= 0 && offset < 60000;
}

/** Reads saved alarms, including ones written by the previous version. */
function restore(value: unknown, now: number): Alarm[] {
  if (!Array.isArray(value)) throw new Error("Unexpected saved data.");
  return value.slice(0, MAX_ALARMS).flatMap((raw): Alarm[] => {
    const a = raw as Partial<Alarm> | null;
    if (!a || typeof a.id !== "string" || !a.id || typeof a.label !== "string" || !isDate(a.date) || !isTime(a.time)) return [];
    if (!Array.isArray(a.days) || !a.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return [];
    const alarm: Alarm = {
      id: a.id, label: a.label.slice(0, 60), date: a.date, time: a.time, days: a.days,
      enabled: a.enabled === true,
      sound: SOUNDS.some((s) => s.id === a.sound) ? (a.sound as SoundId) : "classic",
      snoozeMinutes: [1, 5, 10, 15, 30].includes(a.snoozeMinutes as number) ? (a.snoozeMinutes as number) : 5,
      nextAt: typeof a.nextAt === "number" ? a.nextAt : null,
      snoozeAt: typeof a.snoozeAt === "number" ? a.snoozeAt : null,
    };
    if (!alarm.enabled) alarm.nextAt = null;
    // Overdue times are kept so advance() can ring or report them. Future ones follow the current time zone.
    // Quick timers keep their exact second within the scheduled minute.
    else if (alarm.nextAt === null || (alarm.nextAt > now && !isQuick(alarm))) {
      alarm.nextAt = nextOccurrence(alarm, now);
      alarm.enabled = alarm.nextAt !== null;
    }
    return [alarm];
  });
}

function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86400), h = Math.floor((total % 86400) / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${pad(m)}m ${pad(s)}s` : `${m}m ${pad(s)}s`;
}

function formatTime(time: string, hour12: boolean): string {
  const [h, m] = time.split(":").map(Number);
  return hour12 ? `${h % 12 || 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}` : time;
}

function repeatText(days: number[]): string {
  const key = days.join("");
  if (key === "0123456") return "Every day";
  if (key === "12345") return "Weekdays";
  if (key === "06") return "Weekends";
  return days.map((d) => WEEKDAYS[d]).join(", ");
}

/* ───────────────────────────────── Component ─────────────────────────────────── */

type Form = { label: string; time: string; date: string; days: number[]; sound: SoundId; snoozeMinutes: number };
const EMPTY_FORM: Form = { label: "", time: "07:00", date: "", days: [], sound: "classic", snoozeMinutes: 5 };

const makeId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function OnlineAlarmClock() {
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [editing, setEditing] = useState<string | null>(null);
  const [queue, setQueue] = useState<Ring[]>([]);
  const [soundOn, setSoundOn] = useState(false);
  const [volume, setVolume] = useState(70);
  const [hour12, setHour12] = useState(true);
  const [keepAwake, setKeepAwake] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const alarmsRef = useRef<Alarm[]>([]);
  const loadedRef = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  const voices = useRef<Set<OscillatorNode>>(new Set());
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  /** The single place where alarms change, so memory and storage never drift apart. */
  const commit = useCallback((next: Alarm[]) => {
    alarmsRef.current = next;
    setAlarms(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); }
    catch { setError("Alarms could not be saved. They will be lost if this page closes."); }
  }, []);

  const tick = useCallback(() => {
    const t = Date.now();
    setNow(t);
    if (!loadedRef.current) return;
    const result = advance(alarmsRef.current, t);
    if (!result.changed) return;
    commit(result.alarms);
    if (result.due.length) {
      setQueue((q) => [
        ...q.filter((r) => !result.due.some((a) => a.id === r.alarm.id)),
        ...result.due.map((alarm) => ({ key: `${alarm.id}:${t}`, alarm })),
      ]);
      result.due.forEach((alarm) => {
        try {
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            new Notification(`⏰ ${alarm.label}`, { body: "Your alarm is ringing.", tag: alarm.id });
          }
        } catch { /* some mobile browsers disallow page notifications */ }
      });
    }
    if (result.missed.length) setError(`Missed while this page was inactive: ${result.missed.map((a) => a.label).join(", ")}.`);
  }, [commit]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_KEY);
      if (raw) {
        try {
          const list = restore(JSON.parse(raw), Date.now());
          alarmsRef.current = list;
          setAlarms(list);
        } catch {
          window.localStorage.setItem(`${STORAGE_KEY}-backup`, raw);
          setError("Saved alarms were unreadable. A backup copy was kept in browser storage.");
        }
      }
      const prefs = JSON.parse(window.localStorage.getItem(PREFS_KEY) || "{}");
      if (typeof prefs.volume === "number") setVolume(Math.min(100, Math.max(10, prefs.volume)));
      if (typeof prefs.hour12 === "boolean") setHour12(prefs.hour12);
    } catch {
      setError("Browser storage is unavailable, so alarms may not be saved.");
    }
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    loadedRef.current = true;
    setLoaded(true);
    tick();

    // A worker timer is throttled less in background tabs; the window timer is the fallback.
    const interval = window.setInterval(tick, 500);
    let worker: Worker | null = null;
    try {
      const url = URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),500)"], { type: "text/javascript" }));
      worker = new Worker(url);
      worker.onmessage = tick;
      URL.revokeObjectURL(url);
    } catch { /* blocked by content security policy */ }
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      worker?.terminate();
      document.removeEventListener("visibilitychange", tick);
      void audio.current?.close();
      audio.current = null;
    };
  }, [tick]);

  useEffect(() => {
    if (!loaded) return;
    try { window.localStorage.setItem(PREFS_KEY, JSON.stringify({ volume, hour12 })); } catch { /* optional */ }
  }, [loaded, volume, hour12]);

  const silence = useCallback(() => {
    voices.current.forEach((o) => { try { o.stop(); } catch { /* already ended */ } });
    voices.current.clear();
  }, []);

  const play = useCallback((id: SoundId, loudness: number) => {
    const ctx = audio.current;
    if (!ctx || ctx.state !== "running") return;
    const sound = SOUNDS.find((s) => s.id === id) ?? SOUNDS[0];
    const peak = (sound.wave === "sine" || sound.wave === "triangle" ? 0.4 : 0.16) * (volumeRef.current / 100) * loudness;
    sound.notes.forEach((frequency, i) => {
      if (!frequency) return;
      const start = ctx.currentTime + i * sound.step;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = sound.wave;
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + sound.step * 0.95);
      osc.connect(gain);
      gain.connect(ctx.destination);
      voices.current.add(osc);
      osc.onended = () => { voices.current.delete(osc); osc.disconnect(); gain.disconnect(); };
      osc.start(start);
      osc.stop(start + sound.step);
    });
  }, []);

  /** Browsers only allow audio after a click, so this runs from user actions. */
  const unlockSound = useCallback(async () => {
    try {
      if (!window.AudioContext) throw new Error("unsupported");
      if (!audio.current || audio.current.state === "closed") {
        const ctx = new window.AudioContext();
        ctx.onstatechange = () => setSoundOn(ctx.state === "running");
        audio.current = ctx;
      }
      await audio.current.resume();
      const ok = audio.current.state === "running";
      setSoundOn(ok);
      return ok;
    } catch {
      setError("Sound could not be enabled. Check this site's sound settings.");
      return false;
    }
  }, []);

  const current = queue[0] ?? null;

  // Sound, vibration, tab title and auto-silence follow whichever alarm is at the front.
  useEffect(() => {
    if (!current) return;
    const started = Date.now();
    const title = document.title;
    let flash = false;
    const pulse = () => {
      play(current.alarm.sound, Math.min(1, 0.35 + (Date.now() - started) / 30000)); // fades in
      navigator.vibrate?.([400, 200, 400]);
      flash = !flash;
      document.title = flash ? `⏰ ${current.alarm.label}` : title;
    };
    pulse();
    const loop = window.setInterval(pulse, 1800);
    const limit = window.setTimeout(() => {
      setQueue((q) => q.filter((r) => r.key !== current.key));
      setError(`“${current.alarm.label}” rang for 10 minutes without a response and was silenced.`);
    }, AUTO_SILENCE);
    return () => {
      window.clearInterval(loop);
      window.clearTimeout(limit);
      silence();
      navigator.vibrate?.(0);
      document.title = title;
    };
  }, [current?.key, soundOn, play, silence]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!keepAwake) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        if (!navigator.wakeLock) throw new Error("unsupported");
        const next = await navigator.wakeLock.request("screen");
        if (cancelled) void next.release(); else lock = next;
      } catch {
        if (!cancelled) { setKeepAwake(false); setError("This browser could not keep the screen awake. Check your device's sleep settings."); }
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", request); void lock?.release(); };
  }, [keepAwake]);

  const dismiss = useCallback((snooze: boolean) => {
    if (!current) return;
    const { id, snoozeMinutes, label } = current.alarm;
    commit(alarmsRef.current.map((a) => (a.id === id ? { ...a, snoozeAt: snooze ? Date.now() + snoozeMinutes * 60000 : null } : a)));
    setQueue((q) => q.filter((r) => r.key !== current.key));
    setError("");
    setStatus(snooze ? `“${label}” snoozed for ${snoozeMinutes} min.` : `“${label}” stopped.`);
  }, [commit, current]);

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss(false);
      else if (e.key.toLowerCase() === "s" && !(e.target as HTMLElement).closest("input,textarea,select")) dismiss(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, dismiss]);

  function clearForm() { setForm(EMPTY_FORM); setEditing(null); }

  function reset() { clearForm(); setError(""); setStatus(""); }

  function save() {
    setError(""); setStatus("");
    if (!isTime(form.time)) return setError("Choose a valid alarm time.");
    if (!editing && alarmsRef.current.length >= MAX_ALARMS) return setError(`You can keep up to ${MAX_ALARMS} alarms.`);
    const t = Date.now();
    const days = [...form.days].sort((a, b) => a - b);
    let date = form.date;
    if (days.length) date = dateValue(new Date(t));
    else if (!date) {
      // No date chosen: use the next time the clock shows this value.
      const today = new Date(t);
      date = dateValue(today);
      if (atLocal(date, form.time).getTime() <= t) date = dateValue(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12));
    }
    if (!isDate(date)) return setError("Choose a valid date.");
    if (!days.length) {
      const when = atLocal(date, form.time);
      if (`${pad(when.getHours())}:${pad(when.getMinutes())}` !== form.time) return setError("That time is skipped by a daylight-saving change. Choose another.");
      if (when.getTime() <= t) return setError("Choose a future date and time.");
    }
    const alarm = arm({ ...form, id: editing ?? makeId(), label: form.label.trim() || "Alarm", date, days, enabled: true, nextAt: null, snoozeAt: null }, t);
    commit(editing ? alarmsRef.current.map((a) => (a.id === editing ? alarm : a)) : [...alarmsRef.current, alarm]);
    setQueue((q) => q.filter((r) => r.alarm.id !== alarm.id));
    setStatus(`Alarm ${editing ? "updated" : "set"}. Rings in ${countdown((alarm.nextAt as number) - t)}.`);
    clearForm();
    void unlockSound();
  }

  function quick(minutes: number) {
    if (alarmsRef.current.length >= MAX_ALARMS) return setError(`You can keep up to ${MAX_ALARMS} alarms.`);
    const t = Date.now();
    const at = t + minutes * 60000;
    const d = new Date(at);
    const alarm: Alarm = { id: makeId(), label: `${minutes} min timer`, date: dateValue(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, days: [], enabled: true, sound: form.sound, snoozeMinutes: form.snoozeMinutes, nextAt: at, snoozeAt: null };
    commit([...alarmsRef.current, alarm]);
    setError(""); setStatus(`Quick alarm set for ${minutes} minutes from now.`);
    void unlockSound();
  }

  function toggle(alarm: Alarm) {
    setError(""); setStatus("");
    if (alarm.enabled) {
      commit(alarmsRef.current.map((a) => (a.id === alarm.id ? { ...a, enabled: false, nextAt: null, snoozeAt: null } : a)));
      return;
    }
    const t = Date.now();
    let candidate = alarm;
    if (!alarm.days.length && nextOccurrence(alarm, t) === null) {
      // Re-enabling a finished one-time alarm moves it to the next matching clock time.
      const today = new Date(t);
      let date = dateValue(today);
      if (atLocal(date, alarm.time).getTime() <= t) date = dateValue(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12));
      candidate = { ...alarm, date };
    }
    commit(alarmsRef.current.map((a) => (a.id === alarm.id ? arm(candidate, t) : a)));
    void unlockSound();
  }

  function remove(alarm: Alarm) {
    if (!window.confirm(`Delete “${alarm.label}”?`)) return;
    commit(alarmsRef.current.filter((a) => a.id !== alarm.id));
    setQueue((q) => q.filter((r) => r.alarm.id !== alarm.id));
    if (editing === alarm.id) clearForm();
  }

  function edit(alarm: Alarm) {
    setEditing(alarm.id);
    setForm({ label: alarm.label, time: alarm.time, date: alarm.days.length ? "" : alarm.date, days: alarm.days, sound: alarm.sound, snoozeMinutes: alarm.snoozeMinutes });
    setError(""); setStatus(`Editing “${alarm.label}”.`);
  }

  async function test() {
    if (await unlockSound()) { silence(); play(form.sound, 1); }
  }

  async function askNotifications() {
    try { setPermission(await Notification.requestPermission()); }
    catch { setError("Notification permission could not be requested."); }
  }

  const upcoming = alarms
    .flatMap((a) => [a.snoozeAt, a.enabled ? a.nextAt : null].filter((t): t is number => t !== null).map((at) => ({ a, at })))
    .sort((x, y) => x.at - y.at)[0];
  const date = now === null ? null : new Date(now);
  const seconds = date?.getSeconds() ?? 0;
  const minutes = (date?.getMinutes() ?? 0) + seconds / 60;
  const hours = ((date?.getHours() ?? 0) % 12) + minutes / 60;

  return (
    <ToolShell title="Online Alarm Clock" onReset={reset} wide>
      <div className="rac">
        <header className="rac-hero">
          <svg className="rac-dial" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="47" fill="rgba(255,255,255,.06)" stroke="rgba(255,255,255,.25)" strokeWidth="2" />
            {Array.from({ length: 12 }, (_, i) => <line key={i} x1="50" y1="7" x2="50" y2="12" stroke="#fff" strokeOpacity=".6" strokeWidth="1.5" transform={`rotate(${i * 30} 50 50)`} />)}
            <line x1="50" y1="50" x2="50" y2="27" stroke="#fff" strokeWidth="4" strokeLinecap="round" transform={`rotate(${hours * 30} 50 50)`} />
            <line x1="50" y1="50" x2="50" y2="16" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" transform={`rotate(${minutes * 6} 50 50)`} />
            <line x1="50" y1="58" x2="50" y2="13" stroke="#ff8a5c" strokeWidth="1" transform={`rotate(${seconds * 6} 50 50)`} />
            <circle cx="50" cy="50" r="3" fill="#ff8a5c" />
          </svg>
          <div className="rac-now">
            <strong>{date ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12 }) : "--:--:--"}</strong>
            <span>{date ? date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : " "}</span>
          </div>
          <div className="rac-next">
            <span>NEXT ALARM</span>
            {upcoming && now !== null ? <><strong>{countdown(upcoming.at - now)}</strong><span>{upcoming.a.label}{upcoming.at === upcoming.a.snoozeAt ? " (snoozed)" : ""}</span></> : <strong>None</strong>}
          </div>
        </header>

        {current && (
          <div className="rac-overlay" role="alertdialog" aria-modal="true" aria-label="Alarm ringing">
            <div>
              <span className="rac-bell">⏰</span>
              <h2>{current.alarm.label}</h2>
              <p>{formatTime(current.alarm.time, hour12)}{queue.length > 1 ? ` · ${queue.length - 1} more waiting` : ""}</p>
              {!soundOn && <button type="button" className="rac-btn" onClick={() => void unlockSound()}>🔊 Tap to turn on sound</button>}
              <button type="button" className="rac-primary" autoFocus onClick={() => dismiss(true)}>Snooze {current.alarm.snoozeMinutes} min</button>
              <button type="button" className="rac-btn" onClick={() => dismiss(false)}>Stop alarm</button>
              <small>Keys: S snooze · Esc stop</small>
            </div>
          </div>
        )}

        {!soundOn && alarms.some((a) => a.enabled || a.snoozeAt !== null) && (
          <div className="rac-warn"><span>Sound is off. Browsers need one click after each page load.</span><button type="button" className="rac-btn" onClick={() => void unlockSound()}>Enable sound</button></div>
        )}
        {(error || status) && <p className={`rac-note${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}

        <div className="rac-grid">
          <section className="rac-card">
            <h3>{editing ? "Edit alarm" : "New alarm"}</h3>
            <label className="rac-field"><span>Time</span><input className="rac-time" type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} /></label>
            <label className="rac-field"><span>Name</span><input value={form.label} maxLength={60} placeholder="Wake up" onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
            <div className="rac-label">Repeat</div>
            <div className="rac-days">
              {WEEKDAYS.map((day, i) => <button key={day} type="button" aria-pressed={form.days.includes(i)} onClick={() => setForm({ ...form, days: form.days.includes(i) ? form.days.filter((d) => d !== i) : [...form.days, i] })}>{day}</button>)}
            </div>
            <div className="rac-row">
              {([["Once", []], ["Weekdays", [1, 2, 3, 4, 5]], ["Weekends", [0, 6]], ["Daily", [0, 1, 2, 3, 4, 5, 6]]] as [string, number[]][]).map(([name, days]) => <button key={name} type="button" className="rac-btn" onClick={() => setForm({ ...form, days })}>{name}</button>)}
            </div>
            {!form.days.length && <label className="rac-field"><span>Date (optional: blank means the next such time)</span><input type="date" min={date ? dateValue(date) : undefined} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>}
            <div className="rac-two">
              <label className="rac-field"><span>Sound</span><select value={form.sound} onChange={(e) => setForm({ ...form, sound: e.target.value as SoundId })}>{SOUNDS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label className="rac-field"><span>Snooze</span><select value={form.snoozeMinutes} onChange={(e) => setForm({ ...form, snoozeMinutes: Number(e.target.value) })}>{[1, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
            </div>
            <label className="rac-field"><span>Volume: {volume}%</span><input type="range" min={10} max={100} step={5} value={volume} onChange={(e) => setVolume(Number(e.target.value))} /></label>
            <button type="button" className="rac-primary" disabled={!loaded} onClick={save}>{editing ? "Save changes" : "Set alarm"}</button>
            <div className="rac-row">
              <button type="button" className="rac-btn" onClick={() => void test()}>▶ Test sound</button>
              {editing && <button type="button" className="rac-btn" onClick={reset}>Cancel edit</button>}
            </div>
            <div className="rac-label">Quick alarm</div>
            <div className="rac-row">{[1, 5, 10, 30, 60].map((m) => <button key={m} type="button" className="rac-btn" disabled={!loaded} onClick={() => quick(m)}>+{m} min</button>)}</div>
          </section>

          <section className="rac-card">
            <div className="rac-heading"><h3>Your alarms</h3><span className="rac-hint">{alarms.filter((a) => a.enabled).length} active</span></div>
            {!loaded ? <p className="rac-hint">Loading…</p> : !alarms.length ? <div className="rac-empty"><span>🌙</span><p>No alarms yet.</p></div> : (
              <ul className="rac-list">
                {[...alarms].sort((a, b) => a.time.localeCompare(b.time)).map((a) => {
                  const on = a.enabled || a.snoozeAt !== null;
                  const at = a.snoozeAt ?? a.nextAt;
                  return (
                    <li key={a.id} className={on ? "" : "is-off"}>
                      <div className="rac-info">
                        <strong>{formatTime(a.time, hour12)}</strong>
                        <span>{a.label} · {a.days.length ? repeatText(a.days) : a.date}</span>
                        <small>{at !== null && now !== null ? `${a.snoozeAt !== null ? "Snoozed, rings" : "Rings"} in ${countdown(at - now)}` : "Off"}</small>
                      </div>
                      <button type="button" role="switch" aria-checked={on} aria-label={`Alarm ${a.label}`} className="rac-switch" onClick={() => toggle(on ? { ...a, enabled: true } : a)}><i /></button>
                      <div className="rac-row">
                        <button type="button" className="rac-btn" onClick={() => edit(a)}>Edit</button>
                        <button type="button" className="rac-btn" onClick={() => remove(a)}>Delete</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <section className="rac-card">
          <h3>Reliability settings</h3>
          <div className="rac-checks">
            <label><input type="checkbox" checked={keepAwake} onChange={(e) => setKeepAwake(e.target.checked)} /> Keep screen awake</label>
            <label><input type="checkbox" checked={hour12} onChange={(e) => setHour12(e.target.checked)} /> 12-hour clock</label>
            <span>Sound: <b>{soundOn ? "ready" : "off"}</b></span>
            {permission === "default" ? <button type="button" className="rac-btn" onClick={() => void askNotifications()}>Enable notifications</button> : <span>Notifications: <b>{permission}</b></span>}
          </div>
          <p className="rac-hint">Keep this page open in one tab and your device awake and plugged in. A closed browser or sleeping device cannot ring. For critical wake-ups, also set your phone&apos;s alarm.</p>
        </section>
      </div>

      <style jsx global>{`
        .rac{--ink:#172033;--soft:#667085;--line:#e6e9f0;--brand:#e4572e;display:grid;gap:16px;color:var(--ink)}
        .rac *{box-sizing:border-box}
        .rac h2,.rac h3,.rac p{margin:0}
        .rac h3{font-size:15px;margin-bottom:12px}
        .rac button,.rac input,.rac select{font-family:inherit}
        .rac button:focus-visible,.rac input:focus-visible,.rac select:focus-visible{outline:3px solid rgba(228,87,46,.45);outline-offset:2px}
        .rac button:disabled{opacity:.45;cursor:not-allowed}
        .rac-hero{display:flex;align-items:center;gap:22px;flex-wrap:wrap;padding:24px;border-radius:22px;color:#fff;background:radial-gradient(circle at 85% 0,#5b5bd6 0,transparent 55%),linear-gradient(135deg,#0d1326,#1c2147)}
        .rac-dial{width:112px;height:112px;flex:none}
        .rac-now{flex:1;min-width:200px;display:grid;gap:4px}
        .rac-now strong{font-size:clamp(30px,5vw,48px);font-variant-numeric:tabular-nums;line-height:1.1}
        .rac-now span{font-size:13px;color:#c8cde3}
        .rac-next{display:grid;gap:4px;min-width:160px;padding:13px 16px;border-radius:14px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.14);overflow-wrap:anywhere}
        .rac-next span{font-size:10px;color:#c8cde3;letter-spacing:.08em}
        .rac-next strong{font-size:20px;font-variant-numeric:tabular-nums}
        .rac-grid{display:grid;grid-template-columns:minmax(0,.95fr) minmax(0,1.05fr);gap:16px;align-items:start}
        .rac-card{min-width:0;padding:18px;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
        .rac-heading{display:flex;justify-content:space-between;gap:10px}
        .rac-field{display:grid;gap:6px;margin-bottom:12px;min-width:0}
        .rac-field span,.rac-label{font-size:11px;font-weight:700;color:var(--soft)}
        .rac-field input,.rac-field select{width:100%;padding:11px 12px;border:1px solid #d9dde7;border-radius:11px;background:#fbfcfe;color:var(--ink);font-size:14px}
        .rac-field input[type=range]{padding:0;accent-color:var(--brand)}
        .rac-field .rac-time{font-size:32px;font-weight:800;text-align:center}
        .rac-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
        .rac-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;margin:7px 0}
        .rac-days button{padding:10px 0;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--soft);font-size:11px;font-weight:700;cursor:pointer}
        .rac-days button[aria-pressed="true"]{background:#172033;border-color:#172033;color:#fff}
        .rac-row{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
        .rac-btn{border:1px solid var(--line);background:#fff;color:#172033;border-radius:999px;padding:8px 13px;font-size:11px;font-weight:700;cursor:pointer}
        .rac-btn:hover:not(:disabled){border-color:var(--brand);color:var(--brand)}
        .rac-primary{width:100%;border:0;border-radius:13px;padding:14px;color:#fff;font-size:15px;font-weight:800;cursor:pointer;background:linear-gradient(135deg,#ff7a45,#d9411e);box-shadow:0 10px 24px rgba(228,87,46,.3)}
        .rac-hint{font-size:11px;color:var(--soft);line-height:1.6}
        .rac-note{padding:11px 13px;border-radius:11px;font-size:12px;background:#eef6ff;color:#1d4f82;overflow-wrap:anywhere}
        .rac-note.is-error{background:#fff0f0;color:#a61b1b}
        .rac-warn{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:11px 13px;border:1px solid #f3d38a;border-radius:12px;background:#fff9e8;color:#7a5200;font-size:12px}
        .rac-empty{display:grid;place-items:center;gap:8px;padding:50px 10px;border:1px dashed #d9dde7;border-radius:15px;color:var(--soft);font-size:12px}
        .rac-empty span{font-size:36px}
        .rac-list{list-style:none;margin:0;padding:0;display:grid;gap:9px;max-height:620px;overflow:auto}
        .rac-list li{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;padding:13px;border:1px solid var(--line);border-radius:14px;background:linear-gradient(135deg,#fff,#fafbff)}
        .rac-list li.is-off .rac-info{opacity:.5}
        .rac-info{flex:1;min-width:0;display:grid;gap:2px;overflow-wrap:anywhere}
        .rac-info strong{font-size:25px;font-variant-numeric:tabular-nums}
        .rac-info span{font-size:12px;font-weight:600}
        .rac-info small{font-size:10px;color:var(--soft)}
        .rac-list .rac-row{width:100%;margin:0}
        .rac-switch{flex:none;width:46px;height:26px;padding:3px;border:0;border-radius:99px;background:#cfd4df;cursor:pointer}
        .rac-switch i{display:block;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .2s}
        .rac-switch[aria-checked="true"]{background:var(--brand)}
        .rac-switch[aria-checked="true"] i{transform:translateX(20px)}
        .rac-checks{display:flex;flex-wrap:wrap;align-items:center;gap:10px 18px;margin-bottom:10px;font-size:12px}
        .rac-checks label{display:flex;align-items:center;gap:6px;cursor:pointer}
        .rac-checks input{accent-color:var(--brand)}
        .rac-overlay{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:16px;background:rgba(13,19,38,.82)}
        .rac-overlay>div{width:min(100%,360px);max-height:100%;overflow:auto;display:grid;gap:11px;padding:28px;text-align:center;border-radius:24px;background:#fff;overflow-wrap:anywhere}
        .rac-overlay p,.rac-overlay small{color:var(--soft)}
        .rac-bell{font-size:56px;animation:rac-shake .6s infinite}
        @keyframes rac-shake{0%,100%{transform:rotate(0)}25%{transform:rotate(14deg)}75%{transform:rotate(-14deg)}}
        @media(max-width:760px){.rac-grid{grid-template-columns:minmax(0,1fr)}.rac-hero{padding:18px;justify-content:center;text-align:center}.rac-next{width:100%}}
        @media(prefers-reduced-motion:reduce){.rac *{animation:none!important;transition:none!important}}
      `}</style>
    </ToolShell>
  );
}