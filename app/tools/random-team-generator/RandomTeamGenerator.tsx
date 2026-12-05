"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

type TeamRun = { teams: string[][]; unassigned: string[]; participantCount: number; mode: "count" | "size"; target: number };

function secureInt(max: number): number {
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(value); while (value[0] >= limit);
  return value[0] % max;
}

function shuffle<T>(values: T[]): T[] {
  const result = values.slice();
  for (let index = result.length - 1; index > 0; index--) {
    const swap = secureInt(index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function exportTeams(run: TeamRun) {
  const rows = [["Team", "Participant"], ...run.teams.flatMap((team, index) => team.map((person) => [`Team ${index + 1}`, person])), ...run.unassigned.map((person) => ["Unassigned", person])];
  const csv = rows.map((row) => row.map((field) => `"${field.replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "random-teams.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RandomTeamGenerator() {
  const [people, setPeople] = useState("");
  const [teamCount, setTeamCount] = useState("2");
  const [teamMode, setTeamMode] = useState<"count" | "size">("count");
  const [keepExactSize, setKeepExactSize] = useState(false);
  const [run, setRun] = useState<TeamRun | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function clearCurrentRun() {
    setRun(null);
    setError("");
    setStatus("");
  }

  function reset() {
    setPeople("");
    setTeamCount("2");
    setTeamMode("count");
    setKeepExactSize(false);
    setRun(null);
    setError("");
    setStatus("");
  }

  function createTeams() {
    setError("");
    setStatus("");
    try {
      const names = people.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
      if (names.length < 2) throw new Error("Enter at least two people, one per line.");
      if (names.length > 500) throw new Error("Enter no more than 500 participants at a time.");
      const target = Number(teamCount);
      if (!Number.isInteger(target) || target < 2 || target > 100) throw new Error("Choose a whole number from 2 to 100.");
      if (teamMode === "count" && target > names.length) throw new Error(`You have ${names.length} participants, so you can create no more than ${names.length} teams.`);
      if (teamMode === "size" && target > names.length) throw new Error(`Team size cannot exceed the ${names.length} participants you entered.`);
      const shuffled = shuffle(names);
      let teams: string[][];
      let unassigned: string[] = [];
      if (teamMode === "count") {
        teams = Array.from({ length: target }, () => []);
        shuffled.forEach((name, index) => teams[index % target].push(name));
      } else if (keepExactSize) {
        const completeTeamCount = Math.floor(shuffled.length / target);
        teams = Array.from({ length: completeTeamCount }, (_, index) => shuffled.slice(index * target, (index + 1) * target));
        unassigned = shuffled.slice(completeTeamCount * target);
        if (!teams.length) throw new Error("There are not enough participants to make a full team of the requested size.");
      } else {
        const teamTotal = Math.ceil(shuffled.length / target);
        teams = Array.from({ length: teamTotal }, () => []);
        shuffled.forEach((name, index) => teams[index % teamTotal].push(name));
      }
      const next = { teams, unassigned, participantCount: names.length, mode: teamMode, target };
      setRun(next);
      setStatus(unassigned.length
        ? `${teams.length} full teams created. ${unassigned.length} participant${unassigned.length === 1 ? "" : "s"} left unassigned; use balanced mode to place everyone.`
        : `${names.length} participants shuffled into ${teams.length} teams. ${teamMode === "count" || !keepExactSize ? "Team sizes differ by at most one." : "Every team has the requested size."}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Teams could not be generated.");
    }
  }

  const participantCount = people.split(/\r?\n/).map((name) => name.trim()).filter(Boolean).length;

  return (
    <ToolShell title="Random Team Generator" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">EVERYDAY TOOLKIT · FAST & PRIVATE</span><p>Shuffle a group fairly, choose team count or size, and decide how to handle any remainder.</p></div>
          <span className="suite-local-badge">Secure shuffle · names stay local</span>
        </div>
        <div className="suite-grid team-workspace-grid">
          <section className="suite-card">
            <h3>Team setup</h3>
            <label className="suite-field">
              <span>Participants · one per line ({participantCount}/500)</span>
              <textarea className="tool-input" rows={10} value={people} onChange={(event) => { setPeople(event.target.value); clearCurrentRun(); }} placeholder={"Alex\nJordan\nSam\nTaylor"} />
            </label>
            <p className="suite-muted">Each non-empty line is a participant. Repeated names are kept as separate entries.</p>
            <div className="suite-segment" role="group" aria-label="Team sizing mode">
              <button type="button" className={teamMode === "count" ? "is-active" : ""} aria-pressed={teamMode === "count"} onClick={() => { setTeamMode("count"); clearCurrentRun(); }}>Number of teams</button>
              <button type="button" className={teamMode === "size" ? "is-active" : ""} aria-pressed={teamMode === "size"} onClick={() => { setTeamMode("size"); clearCurrentRun(); }}>People per team</button>
            </div>
            <label className="suite-field">
              <span>{teamMode === "count" ? "Teams to create" : "Target people per team"}</span>
              <input className="tool-input" type="number" min="2" max="100" value={teamCount} onChange={(event) => { setTeamCount(event.target.value); clearCurrentRun(); }} />
            </label>
            {teamMode === "size" && (
              <label className="suite-check"><input type="checkbox" checked={keepExactSize} onChange={(event) => { setKeepExactSize(event.target.checked); clearCurrentRun(); }} /> Create full-size teams only; leave extra people unassigned</label>
            )}
            {teamMode === "size" && <p className="suite-muted">{keepExactSize ? "The final remainder will be listed separately so you can assign it manually." : "Balanced mode assigns everyone; team sizes can be one person smaller than your target."}</p>}
            <button type="button" className="btn" onClick={createTeams}>Shuffle into teams</button>
          </section>
          <section className="suite-card" aria-live="polite">
            <div className="suite-output-heading"><div><h3>Team assignments</h3>{run && <span className="suite-muted">{run.participantCount - run.unassigned.length} assigned · {run.teams.length} teams</span>}</div>{run && <button type="button" className="tool-secondary-button" onClick={() => exportTeams(run)}>Export CSV</button>}</div>
            {run ? (
              <div className="team-results">
                <div className="team-card-grid">{run.teams.map((team, index) => <section className="team-result-card" key={index}><h4><span>Team {index + 1}</span><b>{team.length}</b></h4><ol>{team.map((name, personIndex) => <li key={`${personIndex}-${name}`}>{name}</li>)}</ol></section>)}</div>
                {run.unassigned.length > 0 && <section className="team-unassigned"><h4>Unassigned remainder <span>{run.unassigned.length}</span></h4><ul>{run.unassigned.map((name, index) => <li key={`${index}-${name}`}>{name}</li>)}</ul></section>}
              </div>
            ) : <p className="suite-muted">Your shuffled team assignments will appear here.</p>}
          </section>
        </div>
        {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
      </div>
      <style jsx>{`
        .team-workspace-grid{grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr)}
        .team-results{display:grid;gap:12px}
        .team-card-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px}
        .team-result-card,.team-unassigned{min-width:0;padding:11px;border:1px solid #e6eaf0;border-radius:12px;background:#fff}
        .team-result-card h4,.team-unassigned h4{display:flex;align-items:center;justify-content:space-between;margin:0 0 7px;color:#172033;font-size:12px}
        .team-result-card h4 b,.team-unassigned h4 span{display:grid;place-items:center;min-width:22px;height:22px;padding:0 5px;border-radius:99px;color:#a84424;background:#fff1e9;font-size:10px}
        .team-result-card ol,.team-unassigned ul{display:grid;gap:3px;margin:0;padding-left:22px;color:#39465c;font-size:11px}
        .team-result-card li,.team-unassigned li{margin:0;overflow-wrap:anywhere}
        .team-unassigned{border-color:#f1c0aa;background:#fffaf7}
        .team-unassigned h4{color:#9a3412}
        @media(max-width:720px){.team-workspace-grid{grid-template-columns:minmax(0,1fr)}}
      `}</style>
    </ToolShell>
  );
}
