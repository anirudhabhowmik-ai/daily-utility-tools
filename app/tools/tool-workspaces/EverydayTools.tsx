"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type EverydayToolName =
  | "Dice Roller"
  | "Random Decision Maker"
  | "Coin Flip"
  | "Random Team Generator"
  | "Online Alarm Clock";

type Alarm = { id: string; label: string; date: string; time: string; days: number[]; enabled: boolean };
type DiceTerm = { sign: 1 | -1; count: number; sides: number; fixed?: number };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ALARM_STORAGE_KEY = "toolsab-online-alarms-v1";

function localDateValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function secureInt(max: number): number {
  if (!Number.isInteger(max) || max < 1) throw new Error("Random range must be a positive whole number.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= limit);
  return value[0] % max;
}

function secureFloat(): number {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return value[0] / 0x100000000;
}

function shuffle<T>(values: T[]): T[] {
  const result = values.slice();
  for (let index = result.length - 1; index > 0; index--) {
    const swap = secureInt(index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function parseDiceNotation(value: string): DiceTerm[] {
  const source = value.replace(/\s+/g, "");
  if (!source) throw new Error("Enter dice notation such as 2d6+1 or d20.");
  const terms: DiceTerm[] = [];
  let position = 0;
  while (position < source.length) {
    let sign: 1 | -1 = 1;
    if (source[position] === "+" || source[position] === "-") {
      sign = source[position] === "-" ? -1 : 1;
      position++;
    } else if (position > 0) {
      throw new Error(`Expected + or - at position ${position + 1}.`);
    }
    const match = /^(?:(\d*)d(\d+)|(\d+))/.exec(source.slice(position));
    if (!match) throw new Error(`Invalid dice term near "${source.slice(position)}".`);
    position += match[0].length;
    if (match[3]) {
      terms.push({ sign, count: 0, sides: 0, fixed: Number(match[3]) });
    } else {
      const count = match[1] ? Number(match[1]) : 1;
      const sides = Number(match[2]);
      if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Each dice term must roll between 1 and 100 dice.");
      if (!Number.isInteger(sides) || sides < 2 || sides > 1000) throw new Error("Die sides must be between 2 and 1,000.");
      terms.push({ sign, count, sides });
    }
    if (position < source.length && source[position] !== "+" && source[position] !== "-") throw new Error(`Unexpected character "${source[position]}" in dice notation.`);
  }
  if (terms.reduce((sum, term) => sum + term.count, 0) > 100) throw new Error("Roll no more than 100 dice at a time.");
  return terms;
}

function isAlarm(value: unknown): value is Alarm {
  if (!value || typeof value !== "object") return false;
  const alarm = value as Partial<Alarm>;
  return typeof alarm.id === "string"
    && typeof alarm.label === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(alarm.date ?? "")
    && /^\d{2}:\d{2}$/.test(alarm.time ?? "")
    && typeof alarm.enabled === "boolean"
    && Array.isArray(alarm.days)
    && alarm.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6);
}

export default function EverydayTools({ toolName }: { toolName: EverydayToolName }) {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [diceExpression, setDiceExpression] = useState("2d6+1");
  const [diceTotal, setDiceTotal] = useState(0);
  const [diceValues, setDiceValues] = useState<number[]>([]);
  const [coinFlips, setCoinFlips] = useState(1);
  const [heads, setHeads] = useState(0);
  const [tails, setTails] = useState(0);
  const [choiceCount, setChoiceCount] = useState(1);
  const [repeatChoices, setRepeatChoices] = useState(false);
  const [teamCount, setTeamCount] = useState(2);
  const [teamMode, setTeamMode] = useState<"count" | "size">("count");
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [alarmLabel, setAlarmLabel] = useState("Alarm");
  const [alarmTime, setAlarmTime] = useState("08:00");
  const [alarmDate, setAlarmDate] = useState(() => localDateValue(new Date()));
  const [alarmDays, setAlarmDays] = useState<number[]>([]);
  const [ringing, setRinging] = useState<Alarm | null>(null);
  const [notificationPermission, setNotificationPermission] = useState("default");
  const [alarmsLoaded, setAlarmsLoaded] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const audioContext = useRef<AudioContext | null>(null);
  const firedAlarms = useRef<Set<string>>(new Set());
  const snoozeTimer = useRef<number | null>(null);

  useEffect(() => {
    if (toolName !== "Online Alarm Clock") return;
    try {
      const saved = window.localStorage.getItem(ALARM_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setAlarms(parsed.filter(isAlarm));
        }
      }
      if ("Notification" in window) setNotificationPermission(Notification.permission);
      setAlarmsLoaded(true);
    } catch {
      setError("Saved alarms could not be loaded from this browser.");
    }
  }, [toolName]);

  useEffect(() => {
    if (toolName !== "Online Alarm Clock" || !alarmsLoaded) return;
    try {
      window.localStorage.setItem(ALARM_STORAGE_KEY, JSON.stringify(alarms));
    } catch {
      setError("Alarms could not be saved. Check your browser storage settings.");
    }
  }, [alarms, alarmsLoaded, toolName]);

  function ring(alarm: Alarm) {
    setRinging(alarm);
    try {
      if (audioContext.current && audioContext.current.state === "running") {
        const start = audioContext.current.currentTime;
        const oscillator = audioContext.current.createOscillator();
        const gain = audioContext.current.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(880, start);
        oscillator.frequency.setValueAtTime(660, start + 0.3);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
        gain.gain.setValueAtTime(0.18, start + 0.6);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
        oscillator.connect(gain);
        gain.connect(audioContext.current.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.72);
      }
    } catch {
      setError("The alarm sound could not be played. Keep this page open and check browser audio permissions.");
    }
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(alarm.label || "ToolsAB alarm", { body: `Your alarm is set for ${alarm.time}.` });
      } catch {
        setError("The desktop notification could not be shown. Check browser notification permissions.");
      }
    }
  }

  useEffect(() => {
    if (toolName !== "Online Alarm Clock") return;
    const interval = window.setInterval(() => {
      const now = new Date();
      const date = localDateValue(now);
      setCurrentTime(now);
      const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const weekday = now.getDay();
      for (const key of firedAlarms.current) {
        if (!key.endsWith(`:${date}`)) firedAlarms.current.delete(key);
      }
      for (const alarm of alarms) {
        if (!alarm.enabled || alarm.time !== time) continue;
        const appliesToday = alarm.days.length ? alarm.days.includes(weekday) : alarm.date === date;
        const firedKey = `${alarm.id}:${date}`;
        if (!appliesToday || firedAlarms.current.has(firedKey)) continue;
        firedAlarms.current.add(firedKey);
        ring(alarm);
        if (!alarm.days.length) setAlarms((current) => current.map((item) => item.id === alarm.id ? { ...item, enabled: false } : item));
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [alarms, toolName]);

  useEffect(() => () => {
    if (snoozeTimer.current !== null) window.clearTimeout(snoozeTimer.current);
    if (audioContext.current) void audioContext.current.close();
  }, []);

  function reset() {
    setInput("");
    setOutput("");
    setError("");
    setStatus("");
    setDiceExpression("2d6+1");
    setDiceTotal(0);
    setDiceValues([]);
    setCoinFlips(1);
    setHeads(0);
    setTails(0);
    setChoiceCount(1);
    setRepeatChoices(false);
    setTeamCount(2);
    setTeamMode("count");
    setAlarmLabel("Alarm");
    setAlarmTime("08:00");
    setAlarmDate(localDateValue(new Date()));
    setAlarmDays([]);
    setRinging(null);
  }

  function rollDice() {
    setError("");
    setStatus("");
    try {
      const terms = parseDiceNotation(diceExpression);
      const values: number[] = [];
      let total = 0;
      for (const term of terms) {
        if (term.fixed !== undefined) total += term.sign * term.fixed;
        else {
          for (let index = 0; index < term.count; index++) {
            const result = secureInt(term.sides) + 1;
            values.push(result);
            total += term.sign * result;
          }
        }
      }
      setDiceValues(values);
      setDiceTotal(total);
      setStatus(`Rolled ${values.length} dice using secure browser randomness.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Invalid dice notation.");
    }
  }

  function flipCoins() {
    setError("");
    setStatus("");
    const count = Math.max(1, Math.min(1000, coinFlips));
    const flips = Array.from({ length: count }, () => secureInt(2) === 0);
    const headCount = flips.filter(Boolean).length;
    setHeads(headCount);
    setTails(count - headCount);
    setOutput(flips.slice(0, 100).map((isHeads) => isHeads ? "Heads" : "Tails").join(", "));
    setStatus(`Flipped ${count} coin${count === 1 ? "" : "s"} with browser cryptographic randomness.`);
  }

  function decide() {
    setError("");
    setStatus("");
    const entries = input.split(/\r?\n/).map((line) => {
      const split = line.lastIndexOf("|");
      const label = (split < 0 ? line : line.slice(0, split)).trim();
      const weightText = split < 0 ? "1" : line.slice(split + 1).trim();
      const weight = Number(weightText);
      return { label, weight };
    }).filter((entry) => entry.label);
    if (!entries.length) return setError("Enter at least one choice, one per line.");
    if (entries.some((entry) => !Number.isFinite(entry.weight) || entry.weight <= 0 || entry.weight > 100000)) return setError("Each optional weight must be a number greater than 0 and no greater than 100,000.");
    if (!Number.isInteger(choiceCount) || choiceCount < 1) return setError("Choose a whole number of results from 1 to 100.");
    const amount = Math.max(1, Math.min(choiceCount, repeatChoices ? 100 : entries.length));
    const pool = entries.slice();
    const selected: string[] = [];
    for (let index = 0; index < amount; index++) {
      const totalWeight = pool.reduce((sum, entry) => sum + entry.weight, 0);
      if (!Number.isFinite(totalWeight)) return setError("The combined choice weights are too large to process.");
      let pick = secureFloat() * totalWeight;
      let chosenIndex = pool.length - 1;
      for (let option = 0; option < pool.length; option++) {
        pick -= pool[option].weight;
        if (pick < 0) { chosenIndex = option; break; }
      }
      const chosen = pool[chosenIndex];
      selected.push(chosen.label);
      if (!repeatChoices) pool.splice(chosenIndex, 1);
    }
    setOutput(selected.join("\n"));
    setStatus(`Selected ${selected.length} choice${selected.length === 1 ? "" : "s"} using secure random selection.`);
  }

  function createTeams() {
    setError("");
    setStatus("");
    const names = input.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
    if (names.length < 2) return setError("Enter at least two people, one per line.");
    if (!Number.isInteger(teamCount) || teamCount < 2) return setError("Choose a whole team count or team size of at least two.");
    const shuffled = shuffle(names);
    const numberOfTeams = teamMode === "count" ? Math.max(2, Math.min(teamCount, names.length)) : Math.ceil(names.length / Math.max(1, teamCount));
    const teams = Array.from({ length: numberOfTeams }, () => [] as string[]);
    shuffled.forEach((name, index) => teams[index % numberOfTeams].push(name));
    setOutput(teams.map((team, index) => `Team ${index + 1} (${team.length})\n${team.map((name) => `• ${name}`).join("\n")}`).join("\n\n"));
    setStatus(`${names.length} people were shuffled into ${numberOfTeams} teams. Team sizes differ by at most one.`);
  }

  async function enableAlarmSound() {
    try {
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio is not available in this browser.");
      if (!audioContext.current) audioContext.current = new AudioContextConstructor();
      await audioContext.current.resume();
      setStatus("Alarm sound enabled for this page session.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not enable alarm sound.");
    }
  }

  async function requestNotification() {
    setError("");
    try {
      if (!("Notification" in window)) throw new Error("This browser does not support desktop notifications.");
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      setStatus(permission === "granted" ? "Desktop notifications enabled." : "Notification permission was not granted.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not request notification permission.");
    }
  }

  function addAlarm() {
    setError("");
    setStatus("");
    if (!/^\d{2}:\d{2}$/.test(alarmTime)) return setError("Choose a valid alarm time.");
    if (!alarmDays.length && alarmDate < localDateValue(new Date())) return setError("Choose today or a future date for a one-time alarm.");
    const alarm: Alarm = {
      id: crypto.randomUUID(),
      label: alarmLabel.trim() || "Alarm",
      time: alarmTime,
      date: alarmDate,
      days: alarmDays,
      enabled: true,
    };
    setAlarms((current) => [...current, alarm]);
    setStatus(alarmDays.length ? "Weekly alarm added. Keep this page open for it to ring." : "One-time alarm added. Keep this page open for it to ring.");
  }

  function snooze() {
    if (!ringing) return;
    const alarm = ringing;
    setRinging(null);
    if (snoozeTimer.current) window.clearTimeout(snoozeTimer.current);
    snoozeTimer.current = window.setTimeout(() => {
      snoozeTimer.current = null;
      ring({ ...alarm, label: `${alarm.label} · Snoozed` });
    }, 5 * 60 * 1000);
    setStatus("Snoozed for five minutes. Keep this page open.");
  }

  const title = toolName;

  return (
    <ToolShell title={title} onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">EVERYDAY TOOLKIT · FAST & PRIVATE</span><p>{toolName === "Online Alarm Clock" ? "Set local alarms and manage repeat schedules. Alarms work while this browser page remains open." : "Make quick, fair random choices with secure browser randomness."}</p></div><span className="suite-local-badge">No account required</span></div>

        {toolName === "Dice Roller" && (
          <div className="suite-grid">
            <section className="suite-card">
              <h3>Dice notation</h3>
              <label className="suite-field"><span>Expression</span><input className="tool-input suite-code-input" value={diceExpression} onChange={(event) => setDiceExpression(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") rollDice(); }} placeholder="2d6+1d4-2" /></label>
              <p className="suite-muted">Supports expressions such as 2d6+1d4-2. Roll up to 100 dice with 2–1,000 sides each.</p>
              <div className="suite-segment">{["d4", "d6", "d8", "d10", "d12", "d20", "d100"].map((preset) => <button key={preset} type="button" onClick={() => setDiceExpression(preset === "d6" ? "2d6" : preset)}>{preset}</button>)}</div>
              <button type="button" className="btn" onClick={rollDice}>Roll dice</button>
            </section>
            <section className="suite-card">
              <h3>Roll result</h3>
              <div className="suite-age-hero"><strong>{diceTotal}</strong><span>total</span></div>
              <div className="suite-dice-results">{diceValues.map((value, index) => <span key={index}>{value}</span>)}</div>
              {error && <p className="suite-message is-error" role="alert">{error}</p>}
            </section>
          </div>
        )}

        {toolName === "Coin Flip" && (
          <div className="suite-grid">
            <section className="suite-card"><h3>Flip settings</h3><label className="suite-field"><span>Number of flips · {coinFlips}</span><input type="range" min="1" max="1000" value={coinFlips} onChange={(event) => setCoinFlips(Number(event.target.value))} /></label><p className="suite-muted">Flip from 1 to 1,000 times to see a fair-run distribution.</p><button type="button" className="btn" onClick={flipCoins}>Flip {coinFlips === 1 ? "coin" : `${coinFlips} coins`}</button></section>
            <section className="suite-card"><h3>Results</h3><div className="suite-age-stats"><div><strong>{heads}</strong><span>Heads</span></div><div><strong>{tails}</strong><span>Tails</span></div></div><p className="suite-muted">Showing up to 100 individual flip results below.</p><p className="suite-code-output">{output}</p><button type="button" className="tool-secondary-button" onClick={() => setOutput("")}>Clear list</button></section>
          </div>
        )}

        {toolName === "Random Decision Maker" && (
          <div className="suite-grid">
            <section className="suite-card"><h3>Your choices</h3><label className="suite-field"><span>One option per line · optional weight as “Option | 3”</span><textarea className="tool-input" rows={10} value={input} onChange={(event) => setInput(event.target.value)} placeholder={"Take a walk\nRead a book\nTry something new | 2"} /></label><label className="suite-field"><span>Choices to select · {choiceCount}</span><input type="number" min="1" max="100" className="tool-input" value={choiceCount} onChange={(event) => setChoiceCount(Math.max(1, Math.min(100, Number(event.target.value))))} /></label><label className="suite-check"><input type="checkbox" checked={repeatChoices} onChange={(event) => setRepeatChoices(event.target.checked)} /> Allow the same option to be selected more than once</label><button type="button" className="btn" onClick={decide}>Make a decision</button></section>
            <section className="suite-card"><h3>Selected</h3><textarea className="tool-input" rows={10} readOnly value={output} placeholder="Your randomly selected option will appear here." /></section>
          </div>
        )}

        {toolName === "Random Team Generator" && (
          <div className="suite-grid">
            <section className="suite-card"><h3>Team setup</h3><label className="suite-field"><span>People · one per line</span><textarea className="tool-input" rows={10} value={input} onChange={(event) => setInput(event.target.value)} placeholder={"Alex\nJordan\nSam\nTaylor"} /></label><div className="suite-segment"><button type="button" className={teamMode === "count" ? "is-active" : ""} onClick={() => setTeamMode("count")}>Number of teams</button><button type="button" className={teamMode === "size" ? "is-active" : ""} onClick={() => setTeamMode("size")}>People per team</button></div><label className="suite-field"><span>{teamMode === "count" ? "Teams" : "People per team"}</span><input className="tool-input" type="number" min="2" max="100" value={teamCount} onChange={(event) => setTeamCount(Math.max(2, Math.min(100, Number(event.target.value))))} /></label><button type="button" className="btn" onClick={createTeams}>Shuffle into teams</button></section>
            <section className="suite-card"><h3>Team assignments</h3><textarea className="tool-input" rows={12} readOnly value={output} placeholder="Your balanced teams will appear here." /></section>
          </div>
        )}

        {toolName === "Online Alarm Clock" && (
          <>
            <div className="suite-alarm-banner"><div><strong>Local browser alarms</strong><p>Keep this page open and your device awake. Alarms may not ring if the browser is closed, suspended, or blocked from audio.</p></div><span>{currentTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span></div>
            {ringing && <div className="suite-alarm-ringing" role="alert"><div><strong>⏰ {ringing.label}</strong><span>{ringing.time}</span></div><button type="button" className="tool-secondary-button" onClick={() => setRinging(null)}>Dismiss</button><button type="button" className="btn" onClick={snooze}>Snooze 5 min</button></div>}
            <div className="suite-grid">
              <section className="suite-card"><h3>Set an alarm</h3><label className="suite-field"><span>Alarm name</span><input className="tool-input" maxLength={60} value={alarmLabel} onChange={(event) => setAlarmLabel(event.target.value)} /></label><label className="suite-field"><span>Time · your device's local time</span><input className="tool-input" type="time" value={alarmTime} onChange={(event) => setAlarmTime(event.target.value)} /></label><label className="suite-field"><span>One-time alarm date</span><input className="tool-input" type="date" value={alarmDate} onChange={(event) => setAlarmDate(event.target.value)} /></label><div className="suite-weekday-options">{WEEKDAYS.map((day, index) => <label key={day}><input type="checkbox" checked={alarmDays.includes(index)} onChange={(event) => setAlarmDays((current) => event.target.checked ? [...current, index].sort() : current.filter((value) => value !== index))} />{day}</label>)}</div><p className="suite-muted">Select weekdays for a weekly alarm. Leave all weekdays unchecked for a one-time alarm on the chosen date.</p><div className="suite-actions"><button type="button" className="btn" onClick={addAlarm}>Add alarm</button><button type="button" className="tool-secondary-button" onClick={() => void enableAlarmSound()}>Enable sound</button>{notificationPermission !== "granted" && <button type="button" className="tool-secondary-button" onClick={() => void requestNotification()}>Enable notification</button>}</div></section>
              <section className="suite-card"><div className="suite-output-heading"><h3>Your alarms</h3><span className="suite-muted">{alarms.filter((alarm) => alarm.enabled).length} active</span></div>{alarms.length ? <ul className="suite-alarm-list">{alarms.map((alarm) => <li key={alarm.id}><div><strong>{alarm.label}</strong><span>{alarm.time} · {alarm.days.length ? `Every ${alarm.days.map((day) => WEEKDAYS[day]).join(", ")}` : alarm.date}</span></div><label className="suite-check"><input type="checkbox" checked={alarm.enabled} onChange={(event) => setAlarms((current) => current.map((item) => item.id === alarm.id ? { ...item, enabled: event.target.checked } : item))} />Active</label><button type="button" className="tool-secondary-button" onClick={() => setAlarms((current) => current.filter((item) => item.id !== alarm.id))}>Remove</button></li>)}</ul> : <p className="suite-muted">No alarms set yet.</p>}</section>
            </div>
          </>
        )}

        {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
      </div>
      <style jsx global>{`
        .suite-age-hero{display:flex;align-items:baseline;gap:12px;padding:12px 0;color:#172033}
        .suite-age-hero strong{font-size:clamp(2.4rem,8vw,4rem);line-height:1;color:var(--accent);letter-spacing:-.06em}
        .suite-age-hero span{color:var(--text-muted);font-weight:600}
        .suite-age-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:12px 0}
        .suite-age-stats>div{display:grid;gap:4px;padding:13px;border:1px solid #e7ebf1;border-radius:12px;background:#fff}
        .suite-age-stats strong{font-size:18px;color:#172033}
        .suite-age-stats span,.suite-muted{color:var(--text-muted);font-size:11px;line-height:1.55}
        .suite-dice-results{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}
        .suite-dice-results span{display:grid;place-items:center;min-width:42px;height:42px;padding:0 10px;border:1px solid #f1c0aa;border-radius:12px;color:#a84424;background:#fff5ef;font-size:16px;font-weight:800}
        .suite-code-output{padding:10px;border:1px solid #e6eaf0;border-radius:10px;background:#fafbfc;color:#334155;font:12px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
        .suite-alarm-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 18px;border:1px solid rgba(255,90,31,.18);border-radius:14px;background:linear-gradient(120deg,#fff8f4,#fff)}
        .suite-alarm-banner strong{font-size:13px;color:#172033}
        .suite-alarm-banner p{margin:4px 0 0;color:var(--text-muted);font-size:11px;line-height:1.5}
        .suite-alarm-banner>span{color:var(--accent);font-size:22px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap}
        .suite-alarm-ringing{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:14px;border:1px solid #f2b69d;border-radius:12px;background:#fff3ec}
        .suite-alarm-ringing>div{display:grid;gap:3px;flex:1}
        .suite-alarm-ringing strong{color:#9a3412}
        .suite-alarm-ringing span{font-size:12px}
        .suite-weekday-options{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}
        .suite-weekday-options label{display:flex;align-items:center;gap:5px;padding:7px 9px;border:1px solid #e2e7ee;border-radius:9px;font-size:11px}
        .suite-weekday-options input{accent-color:var(--accent)}
        .suite-alarm-list{display:grid;gap:8px;margin:0;padding:0;list-style:none}
        .suite-alarm-list li{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:11px;border:1px solid #e7ebf1;border-radius:11px}
        .suite-alarm-list li>div{display:grid;gap:3px;flex:1;min-width:120px}
        .suite-alarm-list li>div span{color:var(--text-muted);font-size:10px}
        @media(max-width:500px){.suite-age-stats{grid-template-columns:1fr 1fr}.suite-alarm-banner{align-items:flex-start;flex-direction:column}}
      `}</style>
    </ToolShell>
  );
}
