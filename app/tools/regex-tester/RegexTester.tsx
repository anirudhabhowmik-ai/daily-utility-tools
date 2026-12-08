"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import ToolShell from "../ToolShell";

type Match = { index: number; end: number; text: string; groups: (string | null)[]; named: Record<string, string | null> };
type Result = { key: string; matches: Match[]; replaced: string; split: string[]; tests: boolean[]; truncated: boolean; error: string; ms: number };
type Saved = { name: string; pattern: string; flags: string; replacement: string; tests?: Test[] };
type Test = { text: string; should: boolean };

const LIMIT = 1000;
const STORE = "regex-tester-saved";
const EMPTY: Result = { key: "", matches: [], replaced: "", split: [], tests: [], truncated: false, error: "", ms: 0 };

// Runs in a Web Worker so a runaway pattern can be stopped without freezing the page.
const WORKER = `onmessage = function (e) {
  var d = e.data, t0 = performance.now();
  try {
    var re = new RegExp(d.pattern, d.flags), matches = [], truncated = false, m;
    var many = re.global || re.sticky, unicode = d.flags.indexOf("u") > -1 || d.flags.indexOf("v") > -1;
    while ((m = re.exec(d.input))) {
      if (matches.length === d.limit) { truncated = true; break; }
      var named = {};
      for (var k in m.groups || {}) named[k] = m.groups[k] === undefined ? null : m.groups[k];
      matches.push({ index: m.index, end: m.index + m[0].length, text: m[0], named: named,
        groups: Array.prototype.slice.call(m, 1).map(function (g) { return g === undefined ? null : g; }) });
      if (!many) break;
      if (!m[0]) re.lastIndex += unicode && d.input.codePointAt(re.lastIndex) > 65535 ? 2 : 1;
    }
    postMessage({ tests: d.tests.map(function (t) { return new RegExp(d.pattern, d.flags).test(t.text); }), matches: matches, truncated: truncated, error: "", ms: performance.now() - t0,
      replaced: d.input.replace(new RegExp(d.pattern, d.flags), d.replacement),
      split: d.input.split(new RegExp(d.pattern, d.flags)).slice(0, d.limit).map(String) });
  } catch (err) { postMessage({ tests: [], matches: [], truncated: false, replaced: "", split: [], ms: 0, error: err.message }); }
};`;

const FLAGS: [string, string][] = [["g", "Global"], ["i", "Ignore case"], ["m", "Multiline"], ["s", "Dot all"], ["u", "Unicode"], ["v", "Unicode sets"], ["y", "Sticky"], ["d", "Indices"]];

const PRESETS: (Saved & { sample: string })[] = [
  { name: "Email", pattern: "(?<user>[\\w.+-]+)@(?<domain>[\\w-]+(?:\\.[\\w-]+)+)", flags: "g", replacement: "$<user> at $<domain>", sample: "Write to hello@example.com or sales.team+in@shop.co.in" },
  { name: "URL", pattern: "https?:\\/\\/[^\\s\"'<>]+", flags: "gi", replacement: "<$&>", sample: "Docs: https://example.com/a?x=1 and http://test.org" },
  { name: "Date (YYYY-MM-DD)", pattern: "(?<y>\\d{4})-(?<m>0[1-9]|1[0-2])-(?<d>0[1-9]|[12]\\d|3[01])", flags: "g", replacement: "$<d>/$<m>/$<y>", sample: "Start 2026-01-15, end 2026-12-08." },
  { name: "Indian mobile", pattern: "(?<!\\d)(?:\\+91[\\s-]?)?[6-9]\\d{9}(?!\\d)", flags: "g", replacement: "[phone]", sample: "Call +91 9876543210 or 8123456789." },
  { name: "IPv4 address", pattern: "\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b", flags: "g", replacement: "[ip]", sample: "Server 192.168.1.10, gateway 10.0.0.1" },
  { name: "Hex color", pattern: "#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\\b", flags: "gi", replacement: "color($&)", sample: "Theme: #ff5a1f and #e64a14, text #fff" },
  { name: "Extra spaces", pattern: "[ \\t]{2,}", flags: "g", replacement: " ", sample: "Too    many     spaces here." },
];

const CHEATS: [string, string][] = [[".", "Any character"], ["\\d", "Digit"], ["\\w", "Word character"], ["\\s", "Whitespace"], ["\\b", "Word boundary"], ["^", "Start"], ["$", "End"], ["[abc]", "Any of a, b, c"], ["[^abc]", "None of a, b, c"], ["(abc)", "Capture group"], ["(?<name>)", "Named group"], ["(?:abc)", "Non-capturing group"], ["a|b", "a or b"], ["*", "0 or more"], ["+", "1 or more"], ["?", "Optional"], ["{2,5}", "2 to 5 times"], ["*?", "Lazy repeat"], ["(?=)", "Followed by"], ["(?!)", "Not followed by"], ["(?<=)", "Preceded by"], ["(?<!)", "Not preceded by"]];

function explain(pattern: string): [string, string][] {
  const tokens = pattern.match(/\\[pP]\{[^}]*\}|\\k<[^>]*>|\\u\{[^}]*\}|\\u[\da-fA-F]{4}|\\x[\da-fA-F]{2}|\\c[a-zA-Z]|\\[\s\S]|\[(?:\\[\s\S]|[^\]\\])*\]|\(\?<[=!]|\(\?<[^>]+>|\(\?[:=!]|\{\d+(?:,\d*)?\}\??|[*+?]\??|[()|^$.]|[^\\[\](){}*+?|^$.]+|[\s\S]/g) ?? [];
  const known = new Map(CHEATS);
  const extra: Record<string, string> = { "(": "Start capture group", ")": "End group", "|": "Or", "(?:": "Start non-capturing group", "(?=": "Start lookahead", "(?!": "Start negative lookahead", "(?<=": "Start lookbehind", "(?<!": "Start negative lookbehind", "+?": "1 or more (lazy)", "??": "Optional (lazy)", "\\D": "Not a digit", "\\W": "Not a word character", "\\S": "Not whitespace", "\\n": "Newline", "\\t": "Tab" };
  return tokens.map((t) => [t, extra[t] ?? known.get(t) ?? (t.startsWith("[^") ? "Any character not in this set" : t.startsWith("[") ? "Any character in this set" : t.startsWith("(?<") ? "Start named group" : t.startsWith("{") ? "Repeat count" : t.startsWith("\\") ? "Escape sequence or backreference" : "Literal text")]);
}

// Python and PHP differ from JavaScript, so these are starting points to test in that language.
function portable(lang: string, pattern: string, flags: string, replacement: string) {
  const all = flags.includes("g");
  const mods = ["i", "m", "s"].filter((f) => flags.includes(f));
  const refs = (named: boolean) => replacement.replace(/\\/g, "\\\\").replace(/\$(\$|&|<([^>]+)>|(\d{1,2}))/g, (_, t, name, num) => t === "$" ? "$" : t === "&" ? (named ? "\\g<0>" : "${0}") : named ? `\\g<${name ?? num}>` : num ? "${" + num + "}" : _);
  if (lang === "Python") {
    const p = pattern.replace(/\(\?<(?![=!])/g, "(?P<").replace(/\\k<([^>]+)>/g, "(?P=$1)");
    const f = mods.map((m) => "re." + m.toUpperCase()).join(" | ") || "0";
    return `import re\n\nregex = re.compile(${JSON.stringify(p)}, ${f})\ntext = "your text here"\n\n${all ? "matches = list(regex.finditer(text))" : "match = regex.search(text)"}\nreplaced = regex.sub(${JSON.stringify(refs(true))}, text${all ? "" : ", count=1"})`;
  }
  const quote = (v: string) => "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  const body = pattern.replace(/\\.|~/g, (t) => t === "~" ? "\\~" : t);
  const f = mods.join("") + (/[uv]/.test(flags) ? "u" : "");
  return `<?php\n$regex = ${quote(`~${body}~${f}`)};\n$text = 'your text here';\n\n${all ? "preg_match_all" : "preg_match"}($regex, $text, $matches);\n$replaced = preg_replace($regex, ${quote(refs(false))}, $text${all ? "" : ", 1"});`;
}

const tone = (t: string) => t.startsWith("[") ? "set" : t.startsWith("(") || t === ")" || t === "|" ? "group" : /^([*+?]|\{\d)/.test(t) ? "repeat" : t.startsWith("\\") || /^[.^$]$/.test(t) ? "meta" : "";

function save(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Quotes cells and neutralises spreadsheet formulas.
const csvCell = (v: unknown) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

function highlight(text: string, matches: Match[], active: number) {
  const out: ReactNode[] = [];
  const shown = text.slice(0, 50000);
  let last = 0;
  matches.forEach((m, i) => {
    if (m.index < last || m.end > shown.length) return;
    out.push(shown.slice(last, m.index), <mark key={i} className={`${i === active ? "on" : i % 2 ? "alt" : ""}${m.text ? "" : " zero"}`}>{m.text}</mark>);
    last = m.end;
  });
  out.push(shown.slice(last));
  return out;
}

export default function RegexTester() {
  const [pattern, setPattern] = useState("");
  const [flags, setFlags] = useState("g");
  const [input, setInput] = useState("");
  const [replacement, setReplacement] = useState("");
  const [res, setRes] = useState<Result>(EMPTY);
  const [tab, setTab] = useState("Matches");
  const [active, setActive] = useState(-1);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [status, setStatus] = useState("");
  const [tests, setTests] = useState<Test[]>([]);
  const [draft, setDraft] = useState("");
  const [lang, setLang] = useState("JavaScript");
  const patternRef = useRef<HTMLInputElement>(null);
  const key = JSON.stringify([pattern, flags, input, replacement, tests]);
  const fresh = res.key === key;
  const ready = !!pattern && fresh && !res.error;
  const view = pattern ? res : EMPTY;

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(STORE) || "[]");
      if (Array.isArray(stored)) setSaved(stored);
      const hash = window.location.hash;
      if (hash.startsWith("#regex=")) {
        const d = JSON.parse(decodeURIComponent(hash.slice(7)));
        setPattern(String(d.p ?? "")); setFlags(String(d.f ?? "g")); setReplacement(String(d.r ?? ""));
      }
    } catch { setStatus("Could not load the saved or shared pattern."); }
  }, []);

  useEffect(() => {
    setActive(-1);
    if (!pattern) return;
    let worker: Worker | undefined;
    let timeout = 0;
    const fail = (error: string) => setRes({ ...EMPTY, key, error });
    const delay = window.setTimeout(() => {
      try {
        const url = URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
        worker.onmessage = (e) => { window.clearTimeout(timeout); setRes({ ...e.data, key }); worker?.terminate(); };
        worker.onerror = () => { window.clearTimeout(timeout); fail("The regex engine could not start in this browser."); };
        timeout = window.setTimeout(() => { worker?.terminate(); fail("Stopped after 2 seconds. Check for nested repeats such as (a+)+ or test less text."); }, 2000);
        worker.postMessage({ pattern, flags, input, replacement, tests, limit: LIMIT });
      } catch { fail("The regex engine could not start in this browser."); }
    }, 180);
    return () => { window.clearTimeout(delay); window.clearTimeout(timeout); worker?.terminate(); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (f: string) => setFlags((cur) => cur.includes(f) ? cur.replace(f, "") : (f === "u" ? cur.replace("v", "") : f === "v" ? cur.replace("u", "") : cur) + f);
  const load = (s: Saved) => { setPattern(s.pattern); setFlags(s.flags); setReplacement(s.replacement); setTests(s.tests ?? []); };
  const copy = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); setStatus(`${label} copied.`); }
    catch { setStatus("Clipboard access is unavailable in this browser."); }
  };
  const persist = (next: Saved[]) => {
    setSaved(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); setStatus("Saved patterns updated."); }
    catch { setStatus("This browser blocked saving."); }
  };
  const insert = (token: string) => {
    const el = patternRef.current;
    const start = el?.selectionStart ?? pattern.length, end = el?.selectionEnd ?? pattern.length;
    setPattern(pattern.slice(0, start) + token + pattern.slice(end));
    el?.focus();
  };
  const share = () => copy(`${window.location.href.split("#")[0]}#regex=${encodeURIComponent(JSON.stringify({ p: pattern, f: flags, r: replacement }))}`, "Share link");
  const openFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 2_000_000) return setStatus("Choose a text file under 2 MB.");
    try { setInput(await file.text()); setStatus(`Loaded ${file.name}.`); } catch { setStatus("Could not read that file."); }
  };
  const reset = () => { setPattern(""); setFlags("g"); setInput(""); setReplacement(""); setRes(EMPTY); setStatus(""); setTab("Matches"); setTests([]); setDraft(""); };
  const addTests = (should: boolean) => { setTests([...tests, ...draft.split("\n").filter(Boolean).map((text) => ({ text, should }))].slice(0, 100)); setDraft(""); };
  const passed = ready ? tests.filter((t, i) => res.tests[i] === t.should).length : 0;

  const code = lang !== "JavaScript" ? portable(lang, pattern, flags, replacement) : `const regex = new RegExp(${JSON.stringify(pattern)}, ${JSON.stringify(flags)});
const text = "your text here";

${flags.includes("g") ? "const matches = [...text.matchAll(regex)];" : "const match = regex.exec(text);"}
const replaced = text.replace(regex, ${JSON.stringify(replacement)});`;

  return (
    <ToolShell title="Regex Tester" wide onReset={reset}>
      <div className="rx">
        <style>{CSS}</style>
        <p className="rx-note">Test JavaScript regular expressions live. Your text stays in this browser.</p>

        <div className="rx-card rx-hero">
          <label htmlFor="rx-pattern">Regular expression</label>
          <div className={`rx-pattern${fresh && res.error && pattern ? " bad" : ""}`}>
            <b>/</b>
            <input id="rx-pattern" ref={patternRef} value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder={"(\\w+)@(\\w+\\.\\w+)"} spellCheck={false} autoCapitalize="off" autoComplete="off" />
            <b>/{flags}</b>
          </div>
          {pattern && <code className="rx-tokens" aria-label="Pattern colored by part">{explain(pattern).map(([t, d], i) => <span key={i} className={tone(t)} title={d}>{t}</span>)}</code>}
          <div className="rx-row">
            {FLAGS.map(([f, name]) => <button type="button" key={f} className="rx-chip" aria-pressed={flags.includes(f)} onClick={() => toggle(f)}><code>{f}</code> {name}</button>)}
          </div>
          <div className="rx-row">
            <select aria-label="Load an example" value="" onChange={(e) => { const p = PRESETS[Number(e.target.value)]; load(p); setInput(p.sample); }}>
              <option value="" disabled>Load an example…</option>
              {PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
            </select>
            <button type="button" className="rx-btn main" disabled={!pattern} onClick={() => persist([{ name: pattern.slice(0, 40), pattern, flags, replacement, tests }, ...saved.filter((s) => s.pattern !== pattern)].slice(0, 20))}>Save pattern</button>
            <button type="button" className="rx-btn" disabled={!pattern} onClick={() => void copy(`/${pattern.replace(/\\.|\//g, (t) => t === "/" ? "\\/" : t)}/${flags}`, "Regex")}>Copy regex</button>
            <button type="button" className="rx-btn" disabled={!pattern} onClick={() => void share()}>Copy share link</button>
          </div>
          {saved.length > 0 && <div className="rx-row">{saved.map((s) => <span className="rx-saved" key={s.pattern}><button type="button" onClick={() => load(s)}><code>{s.name}</code></button><button type="button" aria-label={`Delete ${s.name}`} onClick={() => persist(saved.filter((x) => x !== s))}>×</button></span>)}</div>}
        </div>

        <p role="status" className="rx-status">{status}</p>

        <div className="rx-grid">
          <section className="rx-card">
            <div className="rx-head"><h3>Test text</h3><label className="rx-btn">Open file<input type="file" hidden accept=".txt,.log,.csv,.json,.md,.html,.xml,text/*" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }} /></label></div>
            <textarea aria-label="Test text" rows={9} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste your text here, or load an example." spellCheck={false} />
            <small>{input.length.toLocaleString()} characters, {input ? input.split("\n").length : 0} lines</small>
            <h3>Highlighted matches</h3>
            <pre className="rx-box">{input ? highlight(input, view.matches, active) : "Matches light up here."}</pre>
            {input.length > 50000 && <small>Highlighting covers the first 50,000 characters.</small>}
          </section>

          <section className="rx-card">
            <div className="rx-row" role="tablist">
              {["Matches", "Replace", "Split", "Unit tests", "Explain", "Code", "Cheat sheet"].map((t) => <button type="button" role="tab" aria-selected={tab === t} className="rx-tab" key={t} onClick={() => setTab(t)}>{t}</button>)}
            </div>
            {pattern && fresh && res.error && <p className="rx-error" role="alert">{res.error}</p>}

            {tab === "Matches" && <>
              <div className="rx-head">
                <strong>{pattern && !fresh ? "Running…" : `${view.matches.length}${view.truncated ? "+" : ""} match${view.matches.length === 1 ? "" : "es"}`}</strong>
                {ready && <small>{res.ms.toFixed(1)} ms</small>}
              </div>
              <ol className="rx-list">
                {view.matches.map((m, i) => <li key={i} className={i === active ? "on" : ""}>
                  <button type="button" onClick={() => setActive(i)}><small>#{i + 1} at {m.index}–{m.end}</small><code>{m.text || "(empty match)"}</code></button>
                  {m.groups.map((g, n) => <div key={n}><small>Group {n + 1}</small> <code>{g ?? "not matched"}</code></div>)}
                  {Object.entries(m.named).map(([n, g]) => <div key={n}><small>{n}</small> <code>{g ?? "not matched"}</code></div>)}
                </li>)}
              </ol>
              {ready && !view.matches.length && <p className="rx-note">No matches. Check your flags or try an example.</p>}
              {view.truncated && <small>The list and exports hold the first {LIMIT} matches.</small>}
              <div className="rx-row">
                <button type="button" className="rx-btn" disabled={!ready} onClick={() => void copy(res.matches.map((m) => m.text).join("\n"), "Matches")}>Copy matches</button>
                <button type="button" className="rx-btn" disabled={!ready} onClick={() => save("regex-matches.txt", res.matches.map((m, i) => `${i + 1}. [${m.index}] ${JSON.stringify(m.text)} ${m.groups.length ? JSON.stringify(m.groups) : ""}`).join("\n") || "No matches found.", "text/plain")}>TXT</button>
                <button type="button" className="rx-btn" disabled={!ready} onClick={() => save("regex-matches.json", JSON.stringify(res.matches, null, 2), "application/json")}>JSON</button>
                <button type="button" className="rx-btn" disabled={!ready} onClick={() => save("regex-matches.csv", [["number", "start", "end", "match", "groups"], ...res.matches.map((m, i) => [i + 1, m.index, m.end, m.text, m.groups.join(" | ")])].map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv")}>CSV</button>
              </div>
            </>}

            {tab === "Replace" && <>
              <label htmlFor="rx-rep">Replace with</label>
              <input id="rx-rep" value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="$1, $<name>, $& (whole match)" spellCheck={false} />
              <textarea aria-label="Replacement result" rows={9} readOnly value={view.replaced} />
              <div className="rx-row">
                <button type="button" className="rx-btn main" disabled={!ready} onClick={() => void copy(res.replaced, "Result")}>Copy result</button>
                <button type="button" className="rx-btn" disabled={!ready} onClick={() => save("regex-result.txt", res.replaced, "text/plain")}>Download result</button>
              </div>
            </>}

            {tab === "Split" && <ol className="rx-list">{view.split.map((s, i) => <li key={i}><code>{s || "(empty)"}</code></li>)}</ol>}
            {tab === "Unit tests" && <>
              <p className="rx-note">Add one string per line. A match anywhere counts, so use ^ and $ to test the whole string.</p>
              <textarea aria-label="Test strings" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} />
              <div className="rx-row">
                <button type="button" className="rx-btn main" disabled={!draft} onClick={() => addTests(true)}>Add as should match</button>
                <button type="button" className="rx-btn" disabled={!draft} onClick={() => addTests(false)}>Add as should not match</button>
              </div>
              {ready && tests.length > 0 && <strong>{passed} of {tests.length} passed</strong>}
              <ul className="rx-list">{tests.map((t, i) => <li key={i}>
                <b>{!ready ? "Waiting" : res.tests[i] === t.should ? "✓ Pass" : "✗ Fail"}</b> <code>{t.text}</code> <small>should {t.should ? "match" : "not match"}</small>{" "}
                <button type="button" className="rx-btn" onClick={() => setTests(tests.filter((_, n) => n !== i))}>Remove</button>
              </li>)}</ul>
            </>}
            {tab === "Explain" && (pattern ? <ul className="rx-list">{explain(pattern).map(([t, d], i) => <li key={i}><code>{t}</code> <small>{d}</small></li>)}</ul> : <p className="rx-note">Enter a pattern to see each part explained.</p>)}
            {tab === "Code" && <><select aria-label="Code language" value={lang} onChange={(e) => setLang(e.target.value)}><option>JavaScript</option><option>Python</option><option>PHP</option></select>{lang !== "JavaScript" && <p className="rx-note">Matching here uses JavaScript. Test this code in {lang}, as some syntax behaves differently.</p>}<pre className="rx-box">{code}</pre><button type="button" className="rx-btn main" disabled={!ready} onClick={() => void copy(code, "Code")}>Copy code</button></>}
            {tab === "Cheat sheet" && <><p className="rx-note">Select a token to insert it at your cursor.</p><div className="rx-row">{CHEATS.map(([t, d]) => <button type="button" className="rx-chip" key={t} onClick={() => insert(t)}><code>{t}</code> {d}</button>)}</div></>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}

const CSS = `
.rx{--a:#ff5a1f;--b:#e64a14;--line:rgba(128,128,128,.25);display:grid;gap:16px;text-align:left}
.rx *{box-sizing:border-box}
.rx h3,.rx p{margin:0}
.rx-card{display:flex;flex-direction:column;gap:12px;padding:20px;border:1px solid var(--line);border-radius:16px;min-width:0}
.rx-hero{border-top:4px solid var(--a);background:linear-gradient(180deg,rgba(255,90,31,.08),transparent)}
.rx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:16px;align-items:start}
.rx-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rx-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.rx input,.rx textarea,.rx select{font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:10px;padding:10px 12px;max-width:100%}
.rx select option{color:#111;background:#fff}
.rx textarea,.rx code,.rx pre,.rx-pattern input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.rx textarea{width:100%;resize:vertical}
.rx-pattern{display:flex;align-items:center;gap:6px;padding:4px 14px;border:2px solid var(--a);border-radius:12px;font-size:1.15rem}
.rx-pattern b{color:var(--a)}
.rx-pattern.bad{border-color:#d92d20}
.rx .rx-pattern input{flex:1;min-width:0;border:0;outline:0}
.rx-pattern:focus-within{box-shadow:0 0 0 4px rgba(255,90,31,.25)}
.rx button,.rx-btn{font:inherit;color:inherit;cursor:pointer;background:transparent}
.rx-btn,.rx-chip,.rx-tab{border:1px solid var(--line);border-radius:10px;padding:7px 12px;font-size:.88rem}
.rx-chip{border-radius:99px}
.rx-btn:hover,.rx-chip:hover,.rx-tab:hover{border-color:var(--a)}
.rx .rx-btn.main,.rx .rx-chip[aria-pressed="true"],.rx .rx-tab[aria-selected="true"]{background:linear-gradient(135deg,var(--a),var(--b));border-color:var(--b);color:#fff}
.rx button:disabled{opacity:.45;cursor:not-allowed}
.rx :focus-visible{outline:2px solid var(--a);outline-offset:2px}
.rx-saved{display:inline-flex;border:1px solid var(--line);border-radius:8px}
.rx-saved button{border:0;padding:4px 8px}
.rx-box{margin:0;min-height:90px;max-height:320px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border-radius:10px;background:rgba(128,128,128,.08)}
.rx mark{color:inherit;background:rgba(255,90,31,.28);border-bottom:2px solid var(--a)}
.rx mark.alt{background:rgba(230,74,20,.45)}
.rx mark.on{background:var(--b);color:#fff}
.rx mark.zero{border-left:2px solid var(--b)}
.rx-list{list-style:none;margin:0;padding:0;max-height:420px;overflow:auto;display:grid;gap:8px}
.rx-list li{padding:10px 12px;border:1px solid var(--line);border-left:3px solid var(--a);border-radius:8px;overflow-wrap:anywhere;white-space:pre-wrap}
.rx-list li.on{background:rgba(255,90,31,.12)}
.rx-list li>button{display:flex;gap:10px;flex-wrap:wrap;border:0;padding:0;text-align:left}
.rx small,.rx-note{opacity:.72}
.rx-status{min-height:1.2em;color:var(--b);font-size:.9rem}
.rx-error{color:#d92d20}
.rx-tokens{white-space:pre-wrap;overflow-wrap:anywhere}
.rx-tokens .group{color:var(--a);font-weight:700}
.rx-tokens .set{color:#0e9384}
.rx-tokens .repeat{color:#7f56d9;font-weight:700}
.rx-tokens .meta{color:#2e90fa}
`;