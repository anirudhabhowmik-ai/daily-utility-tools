"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type Mode = "decode" | "encode";

type EncodeOptions = {
  amp: boolean;
  lt: boolean;
  gt: boolean;
  quot: boolean;
  apos: boolean;
  nonAscii: boolean;
  allChars: boolean;
  numericHex: boolean;
};

type ConvertResult = {
  output: string;
  warnings: string[];
  changed: number;
};

/* ------------------------------------------------------------------ */
/*  Named entity table                                                 */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES: Record<string, string> = {
  /* ASCII + Latin-1 */
  quot: '"', amp: "&", apos: "'", lt: "<", gt: ">",
  nbsp: "\u00A0", iexcl: "¡", cent: "¢", pound: "£", curren: "¤", yen: "¥",
  brvbar: "¦", sect: "§", uml: "¨", copy: "©", ordf: "ª", laquo: "«",
  not: "¬", shy: "\u00AD", reg: "®", macr: "¯", deg: "°", plusmn: "±",
  sup2: "²", sup3: "³", acute: "´", micro: "µ", para: "¶", middot: "·",
  cedil: "¸", sup1: "¹", ordm: "º", raquo: "»", frac14: "¼", frac12: "½",
  frac34: "¾", iquest: "¿",
  Agrave: "À", Aacute: "Á", Acirc: "Â", Atilde: "Ã", Auml: "Ä", Aring: "Å",
  AElig: "Æ", Ccedil: "Ç", Egrave: "È", Eacute: "É", Ecirc: "Ê", Euml: "Ë",
  Igrave: "Ì", Iacute: "Í", Icirc: "Î", Iuml: "Ï", ETH: "Ð", Ntilde: "Ñ",
  Ograve: "Ò", Oacute: "Ó", Ocirc: "Ô", Otilde: "Õ", Ouml: "Ö", times: "×",
  Oslash: "Ø", Ugrave: "Ù", Uacute: "Ú", Ucirc: "Û", Uuml: "Ü", Yacute: "Ý",
  THORN: "Þ", szlig: "ß",
  agrave: "à", aacute: "á", acirc: "â", atilde: "ã", auml: "ä", aring: "å",
  aelig: "æ", ccedil: "ç", egrave: "è", eacute: "é", ecirc: "ê", euml: "ë",
  igrave: "ì", iacute: "í", icirc: "î", iuml: "ï", eth: "ð", ntilde: "ñ",
  ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ouml: "ö", divide: "÷",
  oslash: "ø", ugrave: "ù", uacute: "ú", ucirc: "û", uuml: "ü", yacute: "ý",
  thorn: "þ", yuml: "ÿ",

  /* Typography */
  OElig: "Œ", oelig: "œ", Scaron: "Š", scaron: "š", Yuml: "Ÿ", fnof: "ƒ",
  circ: "ˆ", tilde: "˜", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009",
  zwnj: "\u200C", zwj: "\u200D", lrm: "\u200E", rlm: "\u200F",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", sbquo: "‚",
  ldquo: "“", rdquo: "”", bdquo: "„", dagger: "†", Dagger: "‡",
  bull: "•", hellip: "…", permil: "‰", prime: "′", Prime: "″",
  lsaquo: "‹", rsaquo: "›", oline: "‾", frasl: "⁄", euro: "€", trade: "™",

  /* Greek */
  Alpha: "Α", Beta: "Β", Gamma: "Γ", Delta: "Δ", Epsilon: "Ε", Zeta: "Ζ",
  Eta: "Η", Theta: "Θ", Iota: "Ι", Kappa: "Κ", Lambda: "Λ", Mu: "Μ", Nu: "Ν",
  Xi: "Ξ", Omicron: "Ο", Pi: "Π", Rho: "Ρ", Sigma: "Σ", Tau: "Τ",
  Upsilon: "Υ", Phi: "Φ", Chi: "Χ", Psi: "Ψ", Omega: "Ω",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ",
  eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν",
  xi: "ξ", omicron: "ο", pi: "π", rho: "ρ", sigmaf: "ς", sigma: "σ",
  tau: "τ", upsilon: "υ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  thetasym: "ϑ", upsih: "ϒ", piv: "ϖ",

  /* Math + logic */
  forall: "∀", part: "∂", exist: "∃", empty: "∅", nabla: "∇", isin: "∈",
  notin: "∉", ni: "∋", prod: "∏", sum: "∑", minus: "−", lowast: "∗",
  radic: "√", prop: "∝", infin: "∞", ang: "∠", and: "∧", or: "∨",
  cap: "∩", cup: "∪", int: "∫", there4: "∴", sim: "∼", cong: "≅",
  asymp: "≈", ne: "≠", equiv: "≡", le: "≤", ge: "≥", sub: "⊂", sup: "⊃",
  nsub: "⊄", sube: "⊆", supe: "⊇", oplus: "⊕", otimes: "⊗", perp: "⊥",
  sdot: "⋅", lceil: "⌈", rceil: "⌉", lfloor: "⌊", rfloor: "⌋",
  lang: "〈", rang: "〉", loz: "◊",

  /* Arrows + symbols */
  larr: "←", uarr: "↑", rarr: "→", darr: "↓", harr: "↔", crarr: "↵",
  lArr: "⇐", uArr: "⇑", rArr: "⇒", dArr: "⇓", hArr: "⇔",
  spades: "♠", clubs: "♣", hearts: "♥", diams: "♦",
  star: "☆", starf: "★", check: "✓", cross: "✗", phone: "☎",
  female: "♀", male: "♂", flat: "♭", natural: "♮", sharp: "♯",
};

/* Names the HTML spec still accepts without a trailing semicolon */
const LEGACY_NAMES = new Set<string>([
  "amp", "AMP", "lt", "LT", "gt", "GT", "quot", "QUOT", "nbsp", "copy",
  "COPY", "reg", "REG", "trade", "laquo", "raquo", "middot", "deg",
  "plusmn", "frac12", "frac14", "frac34", "sup1", "sup2", "sup3", "times",
  "divide", "cent", "pound", "yen", "sect", "para", "micro", "iexcl",
  "iquest", "szlig", "agrave", "aacute", "acirc", "atilde", "auml", "aring",
  "aelig", "ccedil", "egrave", "eacute", "ecirc", "euml", "igrave", "iacute",
  "icirc", "iuml", "ntilde", "ograve", "oacute", "ocirc", "otilde", "ouml",
  "oslash", "ugrave", "uacute", "ucirc", "uuml", "yacute", "yuml", "Agrave",
  "Aacute", "Acirc", "Atilde", "Auml", "Aring", "AElig", "Ccedil", "Egrave",
  "Eacute", "Ecirc", "Euml", "Igrave", "Iacute", "Icirc", "Iuml", "Ntilde",
  "Ograve", "Oacute", "Ocirc", "Otilde", "Ouml", "Oslash", "Ugrave",
  "Uacute", "Ucirc", "Uuml", "Yacute", "hellip", "mdash", "ndash", "lsquo",
  "rsquo", "ldquo", "rdquo", "bull", "dagger", "Dagger", "permil", "prime",
  "Prime", "euro", "larr", "uarr", "rarr", "darr", "harr", "spades",
  "clubs", "hearts", "diams", "loz", "oline", "frasl", "ensp", "emsp",
  "thinsp", "zwnj", "zwj", "lrm", "rlm", "sbquo", "bdquo", "lsaquo",
  "rsaquo", "fnof", "circ", "tilde", "thetasym", "upsih", "piv", "sigmaf",
  "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
  "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi", "rho",
  "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
]);

/* Windows-1252 remapping required by the HTML parsing spec */
const CP1252: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
  0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
  0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
  0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
  0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
  0x9e: 0x017e, 0x9f: 0x0178,
};

/* ------------------------------------------------------------------ */
/*  Conversion engine                                                  */
/* ------------------------------------------------------------------ */

const EMPTY_RESULT: ConvertResult = { output: "", warnings: [], changed: 0 };

function dedupe(list: string[], limit = 10): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= limit) {
      out.push("…and more notices were suppressed.");
      break;
    }
  }
  return out;
}

function numericToChar(code: number, warnings: string[]): string {
  if (!Number.isFinite(code) || code < 0) {
    warnings.push("An invalid numeric reference was replaced with U+FFFD.");
    return "\uFFFD";
  }
  let cp = code;
  if (cp === 0) {
    warnings.push("&#0; (NUL) was replaced with U+FFFD.");
    return "\uFFFD";
  }
  if (cp > 0x10ffff) {
    warnings.push(`Code point ${cp} is outside Unicode range — replaced with U+FFFD.`);
    return "\uFFFD";
  }
  if (cp >= 0xd800 && cp <= 0xdfff) {
    warnings.push(`Surrogate code point ${cp} is invalid — replaced with U+FFFD.`);
    return "\uFFFD";
  }
  if (cp >= 0x80 && cp <= 0x9f && CP1252[cp] !== undefined) {
    cp = CP1252[cp];
  }
  return String.fromCodePoint(cp);
}

function decodeWithDom(entity: string): string {
  if (typeof document === "undefined") return entity;
  const el = document.createElement("textarea");
  el.innerHTML = entity;
  return el.value;
}

function decodeText(source: string, options: { lenient: boolean }): ConvertResult {
  const warnings: string[] = [];
  let changed = 0;

  const output = source.replace(
    /&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*)(;?)/g,
    (match: string, body: string, semi: string) => {
      const isNumeric = body.charAt(0) === "#";

      if (!semi) {
        if (!options.lenient) return match;
        if (!isNumeric && !LEGACY_NAMES.has(body)) return match;
      }

      if (isNumeric) {
        const isHex = body.charAt(1) === "x" || body.charAt(1) === "X";
        const digits = isHex ? body.slice(2) : body.slice(1);
        const code = parseInt(digits, isHex ? 16 : 10);
        changed += 1;
        return numericToChar(code, warnings);
      }

      const named = NAMED_ENTITIES[body];
      if (named !== undefined) {
        changed += 1;
        return named;
      }

      /* Unknown to our table — let the browser's own entity table try */
      const viaDom = decodeWithDom(match);
      if (viaDom !== match) {
        changed += 1;
        return viaDom;
      }

      warnings.push(`Unknown entity ${match} was left unchanged.`);
      return match;
    }
  );

  return { output, warnings: dedupe(warnings), changed };
}

function encodeText(source: string, options: EncodeOptions): ConvertResult {
  const warnings: string[] = [];
  const parts: string[] = [];
  let changed = 0;

  const numeric = (cp: number) =>
    options.numericHex ? `&#x${cp.toString(16).toUpperCase()};` : `&#${cp};`;

  for (const char of source) {
    const cp = char.codePointAt(0) ?? 0;

    if (options.allChars) {
      if (char === "\n" || char === "\r" || char === "\t") {
        parts.push(char);
        continue;
      }
      parts.push(numeric(cp));
      changed += 1;
      continue;
    }

    if (options.amp && char === "&") { parts.push("&amp;"); changed += 1; continue; }
    if (options.lt && char === "<") { parts.push("&lt;"); changed += 1; continue; }
    if (options.gt && char === ">") { parts.push("&gt;"); changed += 1; continue; }
    if (options.quot && char === '"') { parts.push("&quot;"); changed += 1; continue; }
    if (options.apos && char === "'") { parts.push("&#39;"); changed += 1; continue; }
    if (options.nonAscii && cp > 0x7f) { parts.push(numeric(cp)); changed += 1; continue; }

    parts.push(char);
  }

  return { output: parts.join(""), warnings, changed };
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const DEFAULT_ENCODE: EncodeOptions = {
  amp: true,
  lt: true,
  gt: true,
  quot: true,
  apos: true,
  nonAscii: false,
  allChars: false,
  numericHex: false,
};

const PRESETS: Record<string, Partial<EncodeOptions>> = {
  minimal: { amp: true, lt: true, gt: true, quot: false, apos: false, nonAscii: false, allChars: false },
  balanced: { amp: true, lt: true, gt: true, quot: true, apos: true, nonAscii: false, allChars: false },
  aggressive: { amp: true, lt: true, gt: true, quot: true, apos: true, nonAscii: true, allChars: false },
  paranoid: { amp: true, lt: true, gt: true, quot: true, apos: true, nonAscii: true, allChars: true },
};

const SAMPLES: { label: string; mode: Mode; text: string }[] = [
  {
    label: "Encoded article",
    mode: "decode",
    text:
      "&lt;p&gt;Caf&eacute; &amp;amp; cr&egrave;me &mdash; 100&#37; fresh&lt;/p&gt;\n\n&copy; 2024 &quot;Example&quot; &amp; Co.&nbsp;&#x1F44B;",
  },
  {
    label: "Numeric codes",
    mode: "decode",
    text: "&#72;&#101;&#108;&#108;&#111;, &#x1F680; &#169; &#8364; &#128512; &#x2713;",
  },
  {
    label: "Markup to escape",
    mode: "encode",
    text: '<a href="https://example.com?a=1&b=2" title=\'Say "hi"\'>Café & crème</a>',
  },
  {
    label: "Unicode text",
    mode: "encode",
    text: "Zażółć gęślą jaźń — 日本語 — עברית — 🚀🔥 — ✓",
  },
];

const REFERENCE = Object.keys(NAMED_ENTITIES)
  .map((name) => {
    const char = NAMED_ENTITIES[name];
    return { name, char, code: char.codePointAt(0) ?? 0 };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

function utf8Bytes(value: string): number {
  try {
    return new TextEncoder().encode(value).length;
  } catch {
    return value.length;
  }
}

function countLines(value: string): number {
  if (!value) return 0;
  return value.split(/\r\n|\r|\n/).length;
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function HtmlEntityDecoder() {
  const [mode, setMode] = useState<Mode>("decode");
  const [input, setInput] = useState("");
  const [manual, setManual] = useState<ConvertResult | null>(null);
  const [live, setLive] = useState(true);
  const [lenient, setLenient] = useState(true);
  const [encodeOptions, setEncodeOptions] = useState<EncodeOptions>(DEFAULT_ENCODE);
  const [refOpen, setRefOpen] = useState(false);
  const [refQuery, setRefQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState("");

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2300);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    []
  );

  /* ---------------- derived result ---------------- */

  const computed = useMemo<ConvertResult>(() => {
    if (!input) return EMPTY_RESULT;
    return mode === "decode" ? decodeText(input, { lenient }) : encodeText(input, encodeOptions);
  }, [input, mode, lenient, encodeOptions]);

  const output = live ? computed.output : manual ? manual.output : "";
  const warnings = live ? computed.warnings : manual ? manual.warnings : [];
  const changed = live ? computed.changed : manual ? manual.changed : 0;

  const stats = useMemo(() => {
    const chars = Array.from(output).length;
    return {
      chars,
      bytes: utf8Bytes(output),
      lines: countLines(output),
      changed,
    };
  }, [output, changed]);

  const sourceStats = useMemo(
    () => ({
      chars: Array.from(input).length,
      bytes: utf8Bytes(input),
      lines: countLines(input),
    }),
    [input]
  );

  const filteredReference = useMemo(() => {
    const q = refQuery.trim().toLowerCase();
    if (!q) return REFERENCE.slice(0, 240);
    return REFERENCE.filter((item) => {
      const hex = `u+${item.code.toString(16)}`;
      return (
        item.name.toLowerCase().includes(q) ||
        item.char === refQuery ||
        item.char.toLowerCase() === q ||
        hex.startsWith(q) ||
        String(item.code) === q
      );
    }).slice(0, 240);
  }, [refQuery]);

  /* ---------------- actions ---------------- */

  const reset = useCallback(() => {
    setInput("");
    setManual(null);
    setMode("decode");
    setLive(true);
    setLenient(true);
    setEncodeOptions(DEFAULT_ENCODE);
    setRefQuery("");
    setToast("");
  }, []);

  const convert = useCallback(() => {
    if (!input) {
      notify("Add some text to convert first.");
      return;
    }
    const result =
      mode === "decode" ? decodeText(input, { lenient }) : encodeText(input, encodeOptions);
    setManual(result);

    if (mode === "decode") {
      notify(`Decoded ${result.changed} ${result.changed === 1 ? "entity" : "entities"}.`);
    } else {
      notify(`Encoded ${result.changed} ${result.changed === 1 ? "character" : "characters"}.`);
    }
  }, [input, mode, lenient, encodeOptions, notify]);

  const copyResult = useCallback(async () => {
    if (!output) {
      notify("There is nothing to copy yet.");
      return;
    }
    const ok = await writeClipboard(output);
    notify(ok ? "Result copied to the clipboard." : "Clipboard access is unavailable in this browser.");
  }, [output, notify]);

  const swap = useCallback(() => {
    if (!output) return;
    setInput(output);
    setManual(null);
    setMode(mode === "decode" ? "encode" : "decode");
    notify("Result moved to the source, direction flipped.");
  }, [output, mode, notify]);

  const download = useCallback(() => {
    if (!output) return;
    try {
      const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = mode === "decode" ? "decoded-entities.txt" : "encoded-entities.txt";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      notify("File downloaded.");
    } catch {
      notify("Download failed in this browser.");
    }
  }, [output, mode, notify]);

  const readFile = useCallback(
    async (file: File) => {
      if (file.size > 2 * 1024 * 1024) {
        notify("Please pick a file smaller than 2 MB.");
        return;
      }
      try {
        const text = await file.text();
        setInput(text);
        setManual(null);
        notify(`Loaded ${file.name}.`);
      } catch {
        notify("That file could not be read.");
      }
    },
    [notify]
  );

  const handleFileInput = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void readFile(file);
    },
    [readFile]
  );

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        notify("Your clipboard is empty.");
        return;
      }
      setInput(text);
      setManual(null);
      notify("Pasted from the clipboard.");
    } catch {
      notify("The browser blocked clipboard reading. Use Ctrl/Cmd + V instead.");
    }
  }, [notify]);

  const insertSnippet = useCallback(
    (snippet: string) => {
      const el = inputRef.current;
      if (!el) {
        setInput((value) => value + snippet);
        setManual(null);
        return;
      }
      const start = el.selectionStart ?? input.length;
      const end = el.selectionEnd ?? input.length;
      const next = input.slice(0, start) + snippet + input.slice(end);
      setInput(next);
      setManual(null);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + snippet.length, start + snippet.length);
      });
    },
    [input]
  );

  const switchMode = useCallback(
    (next: Mode) => {
      if (next === mode) return;
      if (output && output !== input) setInput(output);
      setMode(next);
      setManual(null);
    },
    [mode, output, input]
  );

  const applyPreset = useCallback((name: keyof typeof PRESETS) => {
    setEncodeOptions((prev) => ({ ...prev, ...PRESETS[name] }));
  }, []);

  const loadSample = useCallback((sample: (typeof SAMPLES)[number]) => {
    setMode(sample.mode);
    setInput(sample.text);
    setManual(null);
    setLive(true);
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (!meta) return;
      if (event.key === "Enter") {
        event.preventDefault();
        convert();
      }
      if (event.shiftKey && (event.key === "c" || event.key === "C")) {
        event.preventDefault();
        void copyResult();
      }
    },
    [convert, copyResult]
  );

  /* ---------------- render ---------------- */

  return (
    <ToolShell title="HTML Entity Encoder & Decoder" wide onReset={reset}>
      <style>{CSS}</style>

      <div className="hx" onKeyDown={handleKeyDown}>
        {/* Hero */}
        <header className="hx-hero">
          <div>
            <span className="hx-eyebrow">HTML ENTITIES · ENCODE &amp; DECODE</span>
            <h2 className="hx-h2">HTML Entity Encoder &amp; Decoder</h2>
            <p className="hx-lede">
              Turn named and numeric HTML entities back into readable text, or escape
              HTML-sensitive characters before they hit your markup. Everything runs in your
              browser — nothing is uploaded, nothing is executed.
            </p>
            <div className="hx-chips">
              <span className="hx-chip hx-chip-live">Runs locally</span>
              <span className="hx-chip">Named + decimal + hex</span>
              <span className="hx-chip">Keyboard shortcuts</span>
              <span className="hx-chip">No file upload</span>
            </div>
          </div>
          <div className="hx-hero-mark" aria-hidden="true">
            &amp;
          </div>
        </header>

        {/* Toolbar */}
        <div className="hx-toolbar">
          <div className="hx-seg" role="tablist" aria-label="Conversion direction">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "decode"}
              data-on={mode === "decode"}
              onClick={() => switchMode("decode")}
            >
              Decode
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "encode"}
              data-on={mode === "encode"}
              onClick={() => switchMode("encode")}
            >
              Encode
            </button>
          </div>

          <div className="hx-toolbar-right">
            <button
              type="button"
              className="hx-toggle"
              data-on={live}
              aria-pressed={live}
              onClick={() => setLive((value) => !value)}
            >
              <span className="hx-dot" />
              Live conversion
            </button>
            <button type="button" className="hx-btn hx-btn-ghost" onClick={reset}>
              Clear all
            </button>
          </div>
        </div>

        {/* Workspace */}
        <div className="hx-grid">
          {/* Source */}
          <section
            className={`hx-card${dragging ? " hx-drop" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file) {
                void readFile(file);
                return;
              }
              const text = event.dataTransfer.getData("text/plain");
              if (text) {
                setInput(text);
                setManual(null);
                notify("Dropped text loaded.");
              }
            }}
          >
            <div className="hx-card-head">
              <h3>Source text</h3>
              <div className="hx-card-tools">
                <button type="button" className="hx-mini" onClick={() => fileRef.current?.click()}>
                  Upload
                </button>
                <button type="button" className="hx-mini" onClick={() => void pasteFromClipboard()}>
                  Paste
                </button>
                <button
                  type="button"
                  className="hx-mini"
                  disabled={!input}
                  onClick={() => {
                    setInput("");
                    setManual(null);
                  }}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="hx-samples">
              <span className="hx-samples-label">Try</span>
              {SAMPLES.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  className="hx-sample"
                  onClick={() => loadSample(sample)}
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <textarea
              ref={inputRef}
              className="hx-area"
              rows={12}
              spellCheck={false}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                setManual(null);
              }}
              placeholder={
                mode === "decode"
                  ? "&lt;p&gt;Caf&eacute; &amp;amp; cr&egrave;me &mdash; 100&#37;&lt;/p&gt;"
                  : 'Text with <tags>, "quotes" & symbols'
              }
            />

            <div className="hx-footline">
              <span>{sourceStats.chars.toLocaleString()} characters</span>
              <span>{sourceStats.bytes.toLocaleString()} bytes</span>
              <span>{sourceStats.lines.toLocaleString()} lines</span>
              <span className="hx-footline-hint">Drop a .txt or .html file anywhere on this panel</span>
            </div>

            {mode === "decode" ? (
              <div className="hx-options">
                <div className="hx-options-head">
                  <span>Decoding options</span>
                </div>
                <label className="hx-check">
                  <input
                    type="checkbox"
                    checked={lenient}
                    onChange={(event) => setLenient(event.target.checked)}
                  />
                  <span>
                    Accept entities without a trailing semicolon <code>{"&amp"}</code> →{" "}
                    <code>{"&"}</code>
                  </span>
                </label>
                <p className="hx-hint">
                  Named, decimal (<code>{"&#169;"}</code>) and hexadecimal (
                  <code>{"&#xA9;"}</code>) references are all decoded. Windows-1252 remapping and
                  surrogate protection follow the HTML parsing spec.
                </p>
              </div>
            ) : (
              <div className="hx-options">
                <div className="hx-options-head">
                  <span>Characters to encode</span>
                  <div className="hx-presets">
                    <button type="button" onClick={() => applyPreset("minimal")}>
                      Minimal
                    </button>
                    <button type="button" onClick={() => applyPreset("balanced")}>
                      Balanced
                    </button>
                    <button type="button" onClick={() => applyPreset("aggressive")}>
                      Aggressive
                    </button>
                    <button type="button" onClick={() => applyPreset("paranoid")}>
                      Paranoid
                    </button>
                  </div>
                </div>

                <div className="hx-checks">
                  <label className="hx-check">
                    <input
                      type="checkbox"
                      checked={encodeOptions.amp}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({ ...prev, amp: event.target.checked }))
                      }
                    />
                    <code>{"&"}</code> → <code>{"&amp;"}</code>
                  </label>
                  <label className="hx-check">
                    <input
                      type="checkbox"
                      checked={encodeOptions.lt}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({ ...prev, lt: event.target.checked }))
                      }
                    />
                    <code>{"<"}</code> → <code>{"&lt;"}</code>
                  </label>
                  <label className="hx-check">
                    <input
                      type="checkbox"
                      checked={encodeOptions.gt}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({ ...prev, gt: event.target.checked }))
                      }
                    />
                    <code>{">"}</code> → <code>{"&gt;"}</code>
                  </label>
                  <label className="hx-check">
                    <input
                      type="checkbox"
                      checked={encodeOptions.quot}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({ ...prev, quot: event.target.checked }))
                      }
                    />
                    <code>{'"'}</code> → <code>{"&quot;"}</code>
                  </label>
                  <label className="hx-check">
                    <input
                      type="checkbox"
                      checked={encodeOptions.apos}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({ ...prev, apos: event.target.checked }))
                      }
                    />
                    <code>{"'"}</code> → <code>{"&#39;"}</code>
                  </label>
                  <label className="hx-check">
                    <input
                      type="checkbox"
                      checked={encodeOptions.nonAscii}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({ ...prev, nonAscii: event.target.checked }))
                      }
                    />
                    All non-ASCII characters
                  </label>
                  <label className="hx-check">
                    <input
                      type="checkbox"
                      checked={encodeOptions.allChars}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({ ...prev, allChars: event.target.checked }))
                      }
                    />
                    Every character (paranoid)
                  </label>
                </div>

                <div className="hx-row">
                  <label className="hx-field">
                    <span>Numeric format</span>
                    <select
                      className="hx-select"
                      value={encodeOptions.numericHex ? "hex" : "dec"}
                      onChange={(event) =>
                        setEncodeOptions((prev) => ({
                          ...prev,
                          numericHex: event.target.value === "hex",
                        }))
                      }
                    >
                      <option value="dec">Decimal — {"&#169;"}</option>
                      <option value="hex">Hexadecimal — {"&#xA9;"}</option>
                    </select>
                  </label>
                </div>
              </div>
            )}

            <div className="hx-actions">
              <button type="button" className="hx-btn hx-btn-primary" onClick={convert}>
                {mode === "decode" ? "Decode entities" : "Encode HTML characters"}
              </button>
              <span className="hx-kbd-hint">
                <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>Enter</kbd>
              </span>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".txt,.html,.htm,.xml,.json,.csv,.svg,text/*"
              hidden
              onChange={handleFileInput}
            />
          </section>

          {/* Result */}
          <section className="hx-card">
            <div className="hx-card-head">
              <h3>Result</h3>
              <div className="hx-card-tools">
                <button
                  type="button"
                  className="hx-mini"
                  disabled={!output}
                  onClick={() => void copyResult()}
                >
                  Copy
                </button>
                <button type="button" className="hx-mini" disabled={!output} onClick={download}>
                  Download
                </button>
                <button type="button" className="hx-mini" disabled={!output} onClick={swap}>
                  Use as source
                </button>
              </div>
            </div>

            <textarea
              className="hx-area hx-area-out"
              rows={12}
              readOnly
              spellCheck={false}
              value={output}
              placeholder="Converted text will appear here."
            />

            <div className="hx-stats">
              <div className="hx-stat">
                <b>{stats.chars.toLocaleString()}</b>
                <span>Characters</span>
              </div>
              <div className="hx-stat">
                <b>{stats.bytes.toLocaleString()}</b>
                <span>Bytes</span>
              </div>
              <div className="hx-stat">
                <b>{stats.lines.toLocaleString()}</b>
                <span>Lines</span>
              </div>
              <div className="hx-stat">
                <b>{stats.changed.toLocaleString()}</b>
                <span>{mode === "decode" ? "Entities" : "Escaped"}</span>
              </div>
            </div>

            {warnings.length > 0 && (
              <div className="hx-warn" role="status">
                <strong>
                  {warnings.length} notice{warnings.length === 1 ? "" : "s"}
                </strong>
                <ul>
                  {warnings.map((warning, index) => (
                    <li key={`${warning}-${index}`}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="hx-note">
              Output is displayed as plain text — it is never parsed or executed as HTML.
              <span className="hx-kbd-hint hx-kbd-hint-inline">
                <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd> to copy
              </span>
            </p>
          </section>
        </div>

        {/* Reference */}
        <section className="hx-card">
          <div className="hx-card-head">
            <h3>Entity reference</h3>
            <button type="button" className="hx-mini" onClick={() => setRefOpen((value) => !value)}>
              {refOpen ? "Hide" : "Show"} common entities ({REFERENCE.length})
            </button>
          </div>

          {refOpen && (
            <>
              <input
                className="hx-input"
                type="search"
                value={refQuery}
                onChange={(event) => setRefQuery(event.target.value)}
                placeholder="Search by name, character or code point (e.g. copy, ©, u+a9)"
              />
              <div className="hx-ref-grid">
                {filteredReference.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    className="hx-ref-item"
                    title={`Insert &${item.name}; at the cursor`}
                    onClick={() => insertSnippet(`&${item.name};`)}
                  >
                    <span className="hx-ref-char">{item.char}</span>
                    <span className="hx-ref-name">{`&${item.name};`}</span>
                    <span className="hx-ref-code">{`U+${item.code.toString(16).toUpperCase()}`}</span>
                  </button>
                ))}
                {filteredReference.length === 0 && (
                  <p className="hx-hint">No match. Try a shorter search term.</p>
                )}
              </div>
              <p className="hx-hint">
                Click any entity to insert it into the source at your cursor position.
              </p>
            </>
          )}
        </section>

        {toast && (
          <div className="hx-toast" role="status">
            {toast}
          </div>
        )}
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const CSS = `
.hx {
  --hx-p: #ff5a1f;
  --hx-p2: #e64a14;
  --hx-ink: #14151a;
  --hx-mut: #6b7280;
  --hx-line: #ece7e2;
  --hx-surf: #ffffff;
  --hx-soft: #fff7f3;
  --hx-r: 18px;
  display: grid;
  gap: 16px;
  color: var(--hx-ink);
  font-size: 14px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.hx *,
.hx *::before,
.hx *::after { box-sizing: border-box; }

/* Hero */
.hx-hero {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 22px 24px;
  border: 1px solid var(--hx-line);
  border-radius: var(--hx-r);
  background: linear-gradient(120deg, #fff5ef 0%, #ffffff 55%, #fff1e8 100%);
}
.hx-hero::before {
  content: "";
  position: absolute;
  width: 280px;
  height: 280px;
  right: -100px;
  top: -130px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255,90,31,.22), rgba(255,90,31,0) 70%);
  pointer-events: none;
}
.hx-eyebrow {
  display: inline-block;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: var(--hx-p2);
}
.hx-h2 {
  margin: 6px 0 6px;
  font-size: 22px;
  line-height: 1.25;
  font-weight: 750;
  letter-spacing: -.02em;
}
.hx-lede {
  margin: 0;
  max-width: 62ch;
  color: #5b6068;
  font-size: 13.5px;
}
.hx-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.hx-chip {
  font-size: 11.5px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid #f2d9cb;
  background: #fff;
  color: #8a5a44;
}
.hx-chip-live {
  color: #fff;
  border-color: transparent;
  background: linear-gradient(135deg, var(--hx-p), var(--hx-p2));
}
.hx-hero-mark {
  position: relative;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 76px;
  height: 76px;
  border-radius: 22px;
  font-size: 38px;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(135deg, var(--hx-p), var(--hx-p2));
  box-shadow: 0 14px 30px -14px rgba(230, 74, 20, .9);
}

/* Toolbar */
.hx-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.hx-toolbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.hx-seg {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: 14px;
  background: #f4f1ee;
}
.hx-seg button {
  border: 0;
  background: transparent;
  padding: 9px 20px;
  border-radius: 11px;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 650;
  color: #6b7280;
  cursor: pointer;
  transition: background .15s ease, color .15s ease, box-shadow .15s ease;
}
.hx-seg button[data-on="true"] {
  background: #fff;
  color: var(--hx-p2);
  box-shadow: 0 2px 10px rgba(20, 21, 26, .09);
}
.hx-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--hx-line);
  background: #fff;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  color: #6b7280;
  cursor: pointer;
  transition: all .15s ease;
}
.hx-toggle[data-on="true"] {
  border-color: #ffc6ac;
  background: var(--hx-soft);
  color: var(--hx-p2);
}
.hx-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #cfd3da;
  transition: background .15s ease, box-shadow .15s ease;
}
.hx-toggle[data-on="true"] .hx-dot {
  background: var(--hx-p);
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .18);
}

/* Cards */
.hx-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.hx-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--hx-line);
  border-radius: var(--hx-r);
  background: var(--hx-surf);
  box-shadow: 0 1px 2px rgba(20, 21, 26, .04), 0 14px 34px -28px rgba(20, 21, 26, .5);
  transition: border-color .15s ease, background .15s ease;
}
.hx-drop {
  border-color: #ffb08c;
  background: #fffaf6;
}
.hx-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.hx-card-head h3 {
  margin: 0;
  font-size: 12px;
  font-weight: 750;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: #3c3f47;
}
.hx-card-tools {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

/* Buttons */
.hx-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid transparent;
  border-radius: 12px;
  padding: 11px 18px;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 650;
  cursor: pointer;
  transition: transform .12s ease, box-shadow .18s ease, background .18s ease, border-color .18s ease, color .18s ease;
}
.hx-btn:active { transform: translateY(1px); }
.hx-btn-primary {
  flex: 1;
  color: #fff;
  background: linear-gradient(135deg, var(--hx-p), var(--hx-p2));
  box-shadow: 0 8px 20px -10px rgba(230, 74, 20, .95);
}
.hx-btn-primary:hover {
  box-shadow: 0 12px 26px -10px rgba(230, 74, 20, 1);
}
.hx-btn-ghost {
  background: #fff;
  border-color: var(--hx-line);
  color: #40434c;
}
.hx-btn-ghost:hover {
  border-color: #ffd0ba;
  background: var(--hx-soft);
  color: var(--hx-p2);
}
.hx-mini {
  border: 1px solid var(--hx-line);
  background: #fff;
  color: #4b4f57;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 6px 11px;
  border-radius: 9px;
  cursor: pointer;
  transition: all .15s ease;
}
.hx-mini:hover:not(:disabled) {
  border-color: #ffc6ac;
  background: var(--hx-soft);
  color: var(--hx-p2);
}
.hx-mini:disabled { opacity: .45; cursor: not-allowed; }

/* Samples */
.hx-samples {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.hx-samples-label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: #9aa0a9;
}
.hx-sample {
  border: 1px dashed #e6ded7;
  background: #fcfbfa;
  color: #5b6068;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all .15s ease;
}
.hx-sample:hover {
  border-color: #ffc6ac;
  border-style: solid;
  background: var(--hx-soft);
  color: var(--hx-p2);
}

/* Inputs */
.hx-area {
  width: 100%;
  min-height: 180px;
  border: 1px solid var(--hx-line);
  border-radius: 14px;
  padding: 14px 16px;
  background: #fff;
  color: #14151a;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 13px;
  line-height: 1.7;
  resize: vertical;
  outline: none;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.hx-area::placeholder { color: #b7bcc4; }
.hx-area:focus {
  border-color: #ffb08c;
  box-shadow: 0 0 0 4px rgba(255, 90, 31, .13);
}
.hx-area-out { background: #fcfbfa; }

.hx-input {
  width: 100%;
  border: 1px solid var(--hx-line);
  border-radius: 12px;
  padding: 10px 14px;
  font-family: inherit;
  font-size: 13px;
  color: var(--hx-ink);
  background: #fff;
  outline: none;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.hx-input:focus {
  border-color: #ffb08c;
  box-shadow: 0 0 0 4px rgba(255, 90, 31, .13);
}

/* Options */
.hx-options {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px dashed #e6ded7;
  border-radius: 14px;
  background: #fcfbfa;
}
.hx-options-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: .07em;
  text-transform: uppercase;
  color: #8a8f99;
}
.hx-presets { display: flex; gap: 6px; flex-wrap: wrap; }
.hx-presets button {
  border: 1px solid var(--hx-line);
  background: #fff;
  color: #5b6068;
  font-family: inherit;
  font-size: 11px;
  font-weight: 650;
  padding: 4px 9px;
  border-radius: 999px;
  cursor: pointer;
  transition: all .15s ease;
}
.hx-presets button:hover {
  border-color: #ffc6ac;
  background: var(--hx-soft);
  color: var(--hx-p2);
}
.hx-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
}
.hx-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: #4b4f57;
  cursor: pointer;
  user-select: none;
}
.hx-check input {
  width: 15px;
  height: 15px;
  accent-color: var(--hx-p);
  cursor: pointer;
}
.hx-check code,
.hx-hint code,
.hx-note code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  background: #fff;
  border: 1px solid var(--hx-line);
  border-radius: 6px;
  padding: 1px 5px;
  color: #8a4a26;
}
.hx-row { display: flex; gap: 12px; flex-wrap: wrap; }
.hx-field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: #4b4f57;
}
.hx-select {
  border: 1px solid var(--hx-line);
  border-radius: 9px;
  padding: 6px 10px;
  font-family: inherit;
  font-size: 12.5px;
  color: #3c3f47;
  background: #fff;
  outline: none;
}
.hx-select:focus {
  border-color: #ffb08c;
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .12);
}
.hx-hint {
  margin: 0;
  font-size: 11.5px;
  color: #8a8f99;
  line-height: 1.6;
}

/* Actions */
.hx-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.hx-kbd-hint {
  font-size: 11px;
  color: #9aa0a9;
  white-space: nowrap;
}
.hx-kbd-hint-inline { margin-left: 8px; }
.hx-kbd-hint kbd {
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 5px;
  border: 1px solid var(--hx-line);
  background: #fff;
  color: #5b6068;
}

/* Stats */
.hx-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.hx-stat {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 9px 12px;
  border: 1px solid var(--hx-line);
  border-radius: 12px;
  background: #faf8f6;
}
.hx-stat b { font-size: 14px; font-weight: 700; }
.hx-stat span {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .07em;
  text-transform: uppercase;
  color: #9aa0a9;
}

/* Warnings */
.hx-warn {
  border: 1px solid #ffd9c4;
  border-radius: 12px;
  background: #fff6f0;
  padding: 10px 12px;
  font-size: 12.5px;
  color: #8a3b12;
}
.hx-warn strong {
  display: block;
  margin-bottom: 4px;
  font-size: 11px;
  letter-spacing: .07em;
  text-transform: uppercase;
}
.hx-warn ul { margin: 0; padding-left: 16px; display: grid; gap: 2px; }

.hx-note {
  margin: 0;
  font-size: 11.5px;
  color: #9aa0a9;
}
.hx-footline {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 11.5px;
  color: #9aa0a9;
}
.hx-footline-hint { margin-left: auto; }

/* Reference */
.hx-ref-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 8px;
  max-height: 320px;
  overflow: auto;
  padding: 2px;
}
.hx-ref-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px;
  border: 1px solid var(--hx-line);
  border-radius: 11px;
  background: #fff;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: all .15s ease;
}
.hx-ref-item:hover {
  border-color: #ffc6ac;
  background: var(--hx-soft);
  transform: translateY(-1px);
  box-shadow: 0 8px 18px -14px rgba(230, 74, 20, .9);
}
.hx-ref-char {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #f7f3ef;
  font-size: 15px;
  color: var(--hx-p2);
}
.hx-ref-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  color: #3c3f47;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hx-ref-code {
  margin-left: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  color: #9aa0a9;
}

/* Toast */
.hx-toast {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translateX(-50%);
  z-index: 90;
  padding: 11px 20px;
  border-radius: 12px;
  background: #14151a;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 18px 40px -18px rgba(0, 0, 0, .75);
  animation: hx-pop .22s ease;
}
@keyframes hx-pop {
  from { opacity: 0; transform: translate(-50%, 10px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}

/* Responsive */
@media (max-width: 900px) {
  .hx-grid { grid-template-columns: 1fr; }
  .hx-hero { flex-direction: column; align-items: flex-start; }
  .hx-hero-mark { display: none; }
}
@media (max-width: 560px) {
  .hx-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hx-footline-hint { margin-left: 0; }
  .hx-btn-primary { width: 100%; }
}
`;