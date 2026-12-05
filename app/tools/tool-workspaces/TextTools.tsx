"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

type TextToolName =
  | "Lorem Ipsum Generator"
  | "Random Name Generator"
  | "Markdown to HTML"
  | "Remove Duplicate Lines"
  | "Random Quote Generator"
  | "Case Converter"
  | "Morse Code Translator";

const morse: Record<string, string> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---",
  K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-",
  U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..", 0: "-----", 1: ".----", 2: "..---",
  3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.",
  "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-",
  "+": ".-.-.", "-": "-....-", "_": "..--.-", "\"": ".-..-.", "$": "...-..-", "@": ".--.-.",
};
const morseReverse = Object.fromEntries(Object.entries(morse).map(([letter, code]) => [code, letter]));

const firstNames: Record<string, string[]> = {
  Global: ["Aarav", "Aisha", "Amara", "Anaya", "Arjun", "Ava", "Daniel", "Elena", "Ethan", "Fatima", "Hana", "Isaac", "Kai", "Leila", "Luca", "Maya", "Noah", "Nia", "Ravi", "Sofia", "Yuna", "Zara"],
  Indian: ["Aarav", "Aditi", "Advait", "Ananya", "Arjun", "Diya", "Ishaan", "Kavya", "Meera", "Neel", "Riya", "Vihaan"],
  Japanese: ["Aiko", "Akira", "Emi", "Haruto", "Hina", "Hiro", "Itsuki", "Kaito", "Mio", "Ren", "Sakura", "Yuki"],
  Arabic: ["Aaliyah", "Amir", "Farah", "Hassan", "Layla", "Malik", "Nadia", "Omar", "Samira", "Zayn"],
  Spanish: ["Alma", "Carlos", "Diego", "Elena", "Isabella", "Javier", "Lucia", "Mateo", "Sofia", "Valentina"],
};
const lastNames: Record<string, string[]> = {
  Global: ["Adams", "Ahmed", "Bennett", "Chen", "Costa", "Diaz", "Garcia", "Gupta", "Haddad", "Kim", "Mori", "Patel", "Reed", "Singh", "Tanaka", "Williams"],
  Indian: ["Agarwal", "Banerjee", "Desai", "Iyer", "Joshi", "Kapoor", "Mehta", "Nair", "Patel", "Rao", "Shah", "Singh"],
  Japanese: ["Aoki", "Fujita", "Hayashi", "Ito", "Kato", "Kobayashi", "Nakamura", "Saito", "Suzuki", "Tanaka", "Watanabe", "Yamamoto"],
  Arabic: ["Abbas", "Darwish", "Farouk", "Haddad", "Khalil", "Mansour", "Nasser", "Rahman", "Saleh", "Youssef"],
  Spanish: ["Alonso", "Castillo", "Cruz", "Fernandez", "Garcia", "Gomez", "Herrera", "Lopez", "Martinez", "Morales", "Reyes", "Vega"],
};

const quoteOpeners = [
  "A small step taken today",
  "A curious mind",
  "The work you do with care",
  "A patient beginning",
  "A kind word offered freely",
  "A new idea",
  "The quiet choice to keep going",
  "A moment of attention",
  "A generous question",
  "The courage to begin again",
];
const quoteMiddles = [
  "can make room for",
  "often reveals",
  "is one way to find",
  "turns uncertainty into",
  "helps us notice",
  "gives shape to",
  "can lead us toward",
  "makes a little more space for",
];
const quoteEndings = [
  "something better.",
  "a path worth following.",
  "the next useful answer.",
  "a gentler kind of progress.",
  "possibility in ordinary places.",
  "the confidence to continue.",
  "a brighter shared moment.",
  "work you can be proud of.",
];

const loremWords = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat".split(" ");

function randomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0) throw new Error("Random range must be a positive whole number.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do {
    crypto.getRandomValues(value);
  } while (value[0] >= limit);
  return value[0] % max;
}

function downloadText(value: string, name: string, type = "text/plain;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(value: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
  await navigator.clipboard.writeText(value);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let index = 0;
  const inline = (text: string) => {
    let safe = escapeHtml(text);
    safe = safe.replace(/`([^`]+)`/g, "<code>$1</code>");
    safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    safe = safe.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    safe = safe.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    safe = safe.replace(/_([^_]+)_/g, "<em>$1</em>");
    safe = safe.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, href: string) => {
      if (!/^(https?:\/\/|mailto:)/i.test(href)) return label;
      return `<a href="${href}" rel="noopener noreferrer">${label}</a>`;
    });
    return safe;
  };

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index++;
      continue;
    }
    if (/^```/.test(line.trim())) {
      const language = line.trim().slice(3).replace(/[^a-zA-Z0-9_-]/g, "");
      index++;
      const code: string[] = [];
      while (index < lines.length && !/^```/.test(lines[index].trim())) code.push(lines[index++]);
      if (index < lines.length) index++;
      blocks.push(`<pre><code${language ? ` class="language-${language}"` : ""}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      blocks.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      index++;
      continue;
    }
    if (/^\s*(---+|___+|\*\*\*+)\s*$/.test(line)) {
      blocks.push("<hr>");
      index++;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/, ""));
      blocks.push(`<blockquote><p>${inline(quote.join(" "))}</p></blockquote>`);
      continue;
    }
    const listMatch = /^\s*([-*+]|\d+\.)\s+(.+)$/.exec(line);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[1]);
      const items: string[] = [];
      while (index < lines.length) {
        const item = /^\s*([-*+]|\d+\.)\s+(.+)$/.exec(lines[index]);
        if (!item || /^\d/.test(item[1]) !== ordered) break;
        items.push(`<li>${inline(item[2])}</li>`);
        index++;
      }
      const tag = ordered ? "ol" : "ul";
      blocks.push(`<${tag}>${items.join("")}</${tag}>`);
      continue;
    }
    const paragraph: string[] = [line];
    index++;
    while (index < lines.length && lines[index].trim() && !/^(#{1,6})\s|^\s*>|^\s*([-*+]|\d+\.)\s|^\s*```/.test(lines[index])) {
      paragraph.push(lines[index++]);
    }
    blocks.push(`<p>${inline(paragraph.join("\n")).replace(/\n/g, "<br>")}</p>`);
  }
  return blocks.join("\n");
}

function makeLorem(paragraphs: number, wordsPerParagraph: number, startWithLorem: boolean): string {
  return Array.from({ length: paragraphs }, (_, paragraphIndex) => {
    const count = wordsPerParagraph + randomInt(9) - 4;
    const words = Array.from({ length: Math.max(5, count) }, (_, index) => {
      if (startWithLorem && paragraphIndex === 0 && index < 2) return index === 0 ? "Lorem" : "ipsum";
      return loremWords[randomInt(loremWords.length)];
    });
    words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1);
    return `${words.join(" ")}.`;
  }).join("\n\n");
}

function createQuote(category: string): string {
  const categories: Record<string, [string[], string[], string[]]> = {
    Motivation: [quoteOpeners, quoteMiddles, quoteEndings],
    Creativity: [
      ["An unfinished sketch", "A playful experiment", "A question asked from a new angle", "A color outside the usual palette"],
      ["can uncover", "invites us to imagine", "gives a fresh shape to", "keeps open"],
      ["a surprising direction.", "a possibility not yet named.", "a more interesting next step.", "the joy of making."],
    ],
    Kindness: [
      ["A little patience", "A thoughtful message", "Listening without rushing", "A generous gesture"],
      ["can soften", "helps build", "makes room for", "reminds us of"],
      ["a difficult day.", "trust that lasts.", "the good we share.", "a more welcoming world."],
    ],
    Wisdom: [
      ["Good questions", "Time spent reflecting", "A mistake understood", "A fact checked carefully"],
      ["can clarify", "teaches us to value", "helps separate", "often brings"],
      ["what matters most.", "the useful lesson.", "assumption from evidence.", "a calmer perspective."],
    ],
  };
  const sets = categories[category] ?? categories.Motivation;
  return `${sets[0][randomInt(sets[0].length)]} ${sets[1][randomInt(sets[1].length)]} ${sets[2][randomInt(sets[2].length)]}`;
}

export default function TextTools({ toolName }: { toolName: TextToolName }) {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [copyError, setCopyError] = useState("");
  const [count, setCount] = useState(4);
  const [wordsPerParagraph, setWordsPerParagraph] = useState(80);
  const [startWithLorem, setStartWithLorem] = useState(true);
  const [nameRegion, setNameRegion] = useState("Global");
  const [dedupeTrim, setDedupeTrim] = useState(true);
  const [dedupeCase, setDedupeCase] = useState(false);
  const [keepBlankLines, setKeepBlankLines] = useState(false);
  const [quoteCategory, setQuoteCategory] = useState("Motivation");
  const [morseMode, setMorseMode] = useState<"encode" | "decode">("encode");
  const [copyAsHtml, setCopyAsHtml] = useState(false);

  const title = toolName;
  const description: Record<TextToolName, string> = {
    "Lorem Ipsum Generator": "Generate placeholder paragraphs with adjustable length and export plain text or HTML.",
    "Random Name Generator": "Create name ideas from curated regional first- and last-name lists, with batch generation and easy copying.",
    "Markdown to HTML": "Convert common Markdown blocks and inline formatting to escaped HTML. Unsafe raw HTML is not executed.",
    "Remove Duplicate Lines": "Deduplicate large text lists with trim, case, and blank-line controls while preserving first occurrence order.",
    "Random Quote Generator": "Create original, category-based quote-style lines and save or copy the results.",
    "Case Converter": "Convert text between sentence, title, upper, lower, camel, Pascal, snake, kebab, and alternating case.",
    "Morse Code Translator": "Translate supported letters, digits, and punctuation to and from International Morse code; play encoded tones.",
  };

  const transformed = useMemo(() => {
    if (toolName === "Lorem Ipsum Generator") {
      return copyAsHtml
        ? output.split(/\n{2,}/).filter(Boolean).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("\n")
        : output;
    }
    if (toolName === "Markdown to HTML") return markdownToHtml(input);
    if (toolName === "Remove Duplicate Lines") {
      const seen = new Set<string>();
      return input.split(/\r?\n/).filter((line) => {
        const candidate = dedupeTrim ? line.trim() : line;
        if (!candidate && !keepBlankLines) return false;
        const key = dedupeCase ? candidate.toLocaleLowerCase() : candidate;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).join("\n");
    }
    if (toolName === "Morse Code Translator") {
      if (morseMode === "encode") {
        return Array.from(input.toUpperCase()).map((char) => char === " " ? "/" : morse[char] ?? (/\s/.test(char) ? "" : `?(${char})`)).filter(Boolean).join(" ");
      }
      return input.trim().split(/\s*\/\s*|\s{2,}/).map((word) =>
        word.trim().split(/\s+/).map((code) => morseReverse[code] ?? `?(${code})`).join(""),
      ).join(" ");
    }
    if (toolName === "Case Converter") {
      const words = input.match(/[\p{L}\p{N}]+/gu) ?? [];
      const lower = words.map((word) => word.toLocaleLowerCase());
      return input ? [
        `UPPERCASE\n${input.toLocaleUpperCase()}`,
        `lowercase\n${input.toLocaleLowerCase()}`,
        `Title Case\n${input.toLocaleLowerCase().replace(/(^|[\s([{])([\p{L}\p{N}])/gu, (_, lead: string, char: string) => lead + char.toLocaleUpperCase())}`,
        `Sentence case\n${input.toLocaleLowerCase().replace(/(^\s*\p{L})/u, (char) => char.toLocaleUpperCase())}`,
        `camelCase\n${lower.map((word, index) => index ? word.charAt(0).toLocaleUpperCase() + word.slice(1) : word).join("")}`,
        `PascalCase\n${lower.map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1)).join("")}`,
        `snake_case\n${lower.join("_")}`,
        `kebab-case\n${lower.join("-")}`,
        `Alternating Case\n${Array.from(input).map((char, index) => index % 2 ? char.toLocaleLowerCase() : char.toLocaleUpperCase()).join("")}`,
      ].join("\n\n") : "";
    }
    return output;
  }, [copyAsHtml, dedupeCase, dedupeTrim, input, keepBlankLines, morseMode, output, toolName]);

  function reset() {
    setInput("");
    setOutput("");
    setStatus("");
    setError("");
    setCopyError("");
    setCount(4);
    setWordsPerParagraph(80);
    setStartWithLorem(true);
    setNameRegion("Global");
    setDedupeTrim(true);
    setDedupeCase(false);
    setKeepBlankLines(false);
    setQuoteCategory("Motivation");
    setMorseMode("encode");
    setCopyAsHtml(false);
  }

  function generate() {
    setError("");
    setStatus("");
    setCopyError("");
    if (toolName === "Lorem Ipsum Generator") {
      setOutput(makeLorem(Math.max(1, Math.min(20, count)), Math.max(20, Math.min(300, wordsPerParagraph)), startWithLorem));
    } else if (toolName === "Random Name Generator") {
      const first = firstNames[nameRegion] ?? firstNames.Global;
      const last = lastNames[nameRegion] ?? lastNames.Global;
      const names = new Set<string>();
      const target = Math.max(1, Math.min(100, count));
      let attempts = 0;
      while (names.size < target && attempts++ < 5000) names.add(`${first[randomInt(first.length)]} ${last[randomInt(last.length)]}`);
      setOutput([...names].join("\n"));
    } else if (toolName === "Random Quote Generator") {
      const quotes = Array.from({ length: Math.max(1, Math.min(20, count)) }, () => createQuote(quoteCategory));
      setOutput(quotes.map((quote, index) => `${index + 1}. “${quote}”\n   — ToolsAB Original`).join("\n\n"));
    } else if (toolName === "Markdown to HTML") {
      setOutput(transformed);
    } else if (toolName === "Morse Code Translator") {
      setOutput(transformed);
    }
    setStatus("Updated locally in your browser.");
  }

  function playMorse() {
    if (morseMode !== "encode" || !transformed) {
      setError("Enter text and choose Encode to play Morse tones.");
      return;
    }
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) {
      setError("Web Audio is not available in this browser.");
      return;
    }
    const context = new AudioContextConstructor();
    const dot = 0.08;
    let at = context.currentTime + 0.05;
    const play = (duration: number) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 650;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.12, at + 0.008);
      gain.gain.setValueAtTime(0.12, at + duration - 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + duration);
      at += duration + dot;
    };
    for (const token of transformed.split(" ")) {
      if (token === "/") {
        at += dot * 3;
      } else {
        for (const mark of token) play(mark === "-" ? dot * 3 : dot);
        at += dot * 2;
      }
    }
    window.setTimeout(() => void context.close(), Math.max(300, (at - context.currentTime) * 1000 + 100));
  }

  async function copy(value = transformed) {
    setCopyError("");
    setStatus("");
    try {
      await copyText(value);
      setStatus("Copied to clipboard.");
    } catch (caught) {
      setCopyError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  return (
    <ToolShell title={title} onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · INSTANT RESULTS</span><p>{description[toolName]}</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>{toolName === "Lorem Ipsum Generator" ? "Choose your output" : toolName === "Random Name Generator" || toolName === "Random Quote Generator" ? "Generation settings" : "Your input"}</h3>
            {toolName === "Lorem Ipsum Generator" && (
              <>
                <label className="suite-field"><span>Paragraphs · {count}</span><input type="range" min="1" max="20" value={count} onChange={(event) => setCount(Number(event.target.value))} /></label>
                <label className="suite-field"><span>Approximate words per paragraph · {wordsPerParagraph}</span><input type="range" min="20" max="300" step="10" value={wordsPerParagraph} onChange={(event) => setWordsPerParagraph(Number(event.target.value))} /></label>
                <label className="suite-check"><input type="checkbox" checked={startWithLorem} onChange={(event) => setStartWithLorem(event.target.checked)} /> Start with “Lorem ipsum”</label>
                <label className="suite-check"><input type="checkbox" checked={copyAsHtml} onChange={(event) => setCopyAsHtml(event.target.checked)} /> Generate HTML paragraphs</label>
              </>
            )}
            {toolName === "Random Name Generator" && (
              <>
                <label className="suite-field"><span>Name style / region</span><select className="tool-input" value={nameRegion} onChange={(event) => setNameRegion(event.target.value)}>{Object.keys(firstNames).map((region) => <option key={region}>{region}</option>)}</select></label>
                <label className="suite-field"><span>Names to generate · {count}</span><input type="range" min="1" max="100" value={count} onChange={(event) => setCount(Number(event.target.value))} /></label>
                <p className="suite-muted">Names are randomly combined from curated sample lists. They are suggestions, not a complete cultural name database.</p>
              </>
            )}
            {toolName === "Random Quote Generator" && (
              <>
                <label className="suite-field"><span>Theme</span><select className="tool-input" value={quoteCategory} onChange={(event) => setQuoteCategory(event.target.value)}><option>Motivation</option><option>Creativity</option><option>Kindness</option><option>Wisdom</option></select></label>
                <label className="suite-field"><span>Quotes · {count}</span><input type="range" min="1" max="20" value={count} onChange={(event) => setCount(Number(event.target.value))} /></label>
                <p className="suite-muted">Each result is generated from original text fragments, not attributed to a real person.</p>
              </>
            )}
            {toolName !== "Lorem Ipsum Generator" && toolName !== "Random Name Generator" && toolName !== "Random Quote Generator" && (
              <label className="suite-field">
                <span>{toolName === "Markdown to HTML" ? "Markdown source" : toolName === "Remove Duplicate Lines" ? "Lines to clean" : toolName === "Case Converter" ? "Text to convert" : "Text or Morse code"}</span>
                <textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(event) => { setInput(event.target.value); setError(""); }} placeholder={toolName === "Markdown to HTML" ? "# Heading\n\nWrite **bold**, *italic*, `code`, lists, links, or fenced code." : toolName === "Remove Duplicate Lines" ? "Paste one item per line…" : toolName === "Morse Code Translator" ? "Type text to encode, or dot/dash groups to decode…" : "Type or paste text here…"} />
              </label>
            )}
            {toolName === "Remove Duplicate Lines" && (
              <>
                <label className="suite-check"><input type="checkbox" checked={dedupeTrim} onChange={(event) => setDedupeTrim(event.target.checked)} /> Ignore leading/trailing whitespace when comparing</label>
                <label className="suite-check"><input type="checkbox" checked={dedupeCase} onChange={(event) => setDedupeCase(event.target.checked)} /> Ignore letter case</label>
                <label className="suite-check"><input type="checkbox" checked={keepBlankLines} onChange={(event) => setKeepBlankLines(event.target.checked)} /> Keep one blank line</label>
              </>
            )}
            {toolName === "Morse Code Translator" && (
              <div className="suite-segment"><button type="button" className={morseMode === "encode" ? "is-active" : ""} onClick={() => setMorseMode("encode")}>Text to Morse</button><button type="button" className={morseMode === "decode" ? "is-active" : ""} onClick={() => setMorseMode("decode")}>Morse to text</button></div>
            )}
          </section>

          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>Result</h3><span className="suite-muted">{toolName === "Remove Duplicate Lines" ? `${input.split(/\r?\n/).filter(Boolean).length} input lines` : toolName === "Markdown to HTML" ? "Raw HTML is escaped for safety" : "Generated and processed locally"}</span></div></div>
            {(toolName === "Lorem Ipsum Generator" || toolName === "Random Name Generator" || toolName === "Random Quote Generator") ? (
              <textarea className="tool-input suite-code-input" rows={12} readOnly value={transformed} placeholder="Your generated text will appear here." />
            ) : toolName === "Markdown to HTML" ? (
              <textarea className="tool-input suite-code-input" rows={12} readOnly value={output || transformed} placeholder="Converted HTML will appear here." />
            ) : (
              <textarea className="tool-input suite-code-input" rows={12} readOnly value={transformed} placeholder={toolName === "Remove Duplicate Lines" ? "Cleaned text will appear here." : "Your converted text will appear here."} />
            )}
            {toolName === "Markdown to HTML" && <div className="suite-html-preview"><strong>Safe preview</strong><div dangerouslySetInnerHTML={{ __html: output || transformed }} /></div>}
            <div className="suite-actions">
              <button type="button" className="btn" onClick={generate}>{toolName === "Lorem Ipsum Generator" || toolName === "Random Name Generator" || toolName === "Random Quote Generator" ? "Generate" : "Update result"}</button>
              {toolName === "Morse Code Translator" && <button type="button" className="tool-secondary-button" onClick={playMorse}>Play tone</button>}
              <button type="button" className="tool-secondary-button" onClick={() => void copy(transformed)}>Copy result</button>
              <button type="button" className="tool-secondary-button" onClick={() => downloadText(transformed, toolName.toLowerCase().replaceAll(" ", "-") + (toolName === "Markdown to HTML" || toolName === "Lorem Ipsum Generator" && copyAsHtml ? ".html" : ".txt"), toolName === "Markdown to HTML" || toolName === "Lorem Ipsum Generator" && copyAsHtml ? "text/html;charset=utf-8" : undefined)}>Download</button>
            </div>
            {(status || error || copyError) && <p className={`suite-message${error || copyError ? " is-error" : ""}`} role={error || copyError ? "alert" : "status"}>{error || copyError || status}</p>}
          </section>
        </div>

        {toolName === "Morse Code Translator" && <p className="suite-muted">International Morse is supported for A–Z, 0–9, and common punctuation. Use spaces between Morse letters and “/” between words when decoding. Unsupported characters are marked.</p>}
        {toolName === "Markdown to HTML" && <p className="suite-muted">Supports headings, paragraphs, emphasis, links, blockquotes, lists, horizontal rules, inline code, and fenced code blocks. Raw HTML, tables, and extended Markdown syntax are not supported. Links are limited to HTTP(S) and mailto.</p>}
      </div>
      <style jsx global>{`
        .suite-html-preview{margin-top:14px;padding:14px;border:1px solid #e6eaf0;border-radius:12px;background:#fff;color:#263248;overflow-wrap:anywhere}
        .suite-html-preview>strong{display:block;margin-bottom:8px;color:var(--text-muted);font-size:10px;text-transform:uppercase;letter-spacing:.08em}
        .suite-html-preview h1,.suite-html-preview h2,.suite-html-preview h3{margin:12px 0 6px}
        .suite-html-preview p{margin:7px 0;line-height:1.55}
        .suite-html-preview pre{overflow:auto;padding:10px;border-radius:8px;background:#f4f6f9}
        .suite-html-preview code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
        .suite-html-preview blockquote{margin:8px 0;padding-left:12px;border-left:3px solid var(--accent)}
      `}</style>
    </ToolShell>
  );
}
