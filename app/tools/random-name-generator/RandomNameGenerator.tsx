"use client";

import {
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type Gender = "any" | "m" | "f";
type MiddleMode = "none" | "initial" | "full";
type Order = "first-last" | "last-first";
type CaseStyle = "title" | "upper" | "lower";
type Format = "text" | "csv" | "json" | "markdown";
type Separator = "newline" | "comma" | "semicolon" | "bullet";

type Pool = {
  label: string;
  first: { m: string[]; f: string[] };
  last: string[];
};

type Person = { id: string; first: string; middle: string; last: string };

type Settings = {
  pools: string[];
  gender: Gender;
  firstInitial: string;
  lastInitial: string;
  count: number;
  seed: string;
  middle: MiddleMode;
  hyphenate: boolean;
  order: Order;
  caseStyle: CaseStyle;
  numbering: boolean;
  format: Format;
  separator: Separator;
};

type HistoryEntry = {
  id: string;
  at: number;
  seed: string;
  settings: Settings;
  people: Person[];
};

/* ------------------------------------------------------------------ */
/*  Data                                                               */
/* ------------------------------------------------------------------ */

const POOLS: Record<string, Pool> = {
  Global: {
    label: "Global",
    first: {
      m: ["Aarav", "Arjun", "Daniel", "Ethan", "Isaac", "Kai", "Luca", "Noah", "Ravi", "Omar", "Mateo", "Hiro", "Adam", "Leo", "Samir"],
      f: ["Aisha", "Amara", "Anaya", "Ava", "Elena", "Fatima", "Hana", "Leila", "Maya", "Nia", "Sofia", "Yuna", "Zara", "Isabella", "Noor"],
    },
    last: ["Adams", "Ahmed", "Bennett", "Chen", "Costa", "Diaz", "Garcia", "Gupta", "Haddad", "Kim", "Mori", "Patel", "Reed", "Singh", "Tanaka", "Williams"],
  },
  Indian: {
    label: "Indian",
    first: {
      m: ["Aarav", "Advait", "Arjun", "Ishaan", "Neel", "Vihaan", "Rohan", "Kabir", "Aditya", "Karan", "Rishabh", "Dev"],
      f: ["Aditi", "Ananya", "Diya", "Kavya", "Meera", "Riya", "Priya", "Sneha", "Anika", "Isha", "Nisha", "Tara"],
    },
    last: ["Agarwal", "Banerjee", "Desai", "Iyer", "Joshi", "Kapoor", "Mehta", "Nair", "Patel", "Rao", "Shah", "Singh", "Verma", "Chatterjee", "Reddy", "Gupta"],
  },
  Japanese: {
    label: "Japanese",
    first: {
      m: ["Akira", "Haruto", "Hiro", "Itsuki", "Kaito", "Ren", "Daiki", "Sota", "Yuto", "Riku", "Takumi", "Kenji"],
      f: ["Aiko", "Emi", "Hina", "Mio", "Sakura", "Yuki", "Aoi", "Hikari", "Mei", "Rin", "Sora", "Yui"],
    },
    last: ["Aoki", "Fujita", "Hayashi", "Ito", "Kato", "Kobayashi", "Nakamura", "Saito", "Suzuki", "Tanaka", "Watanabe", "Yamamoto", "Matsumoto", "Inoue", "Shimizu", "Ogawa"],
  },
  Korean: {
    label: "Korean",
    first: {
      m: ["Minjun", "Seojun", "Jihoon", "Hyunwoo", "Junseo", "Doyun", "Jisung", "Taeyang", "Minho", "Seungmin"],
      f: ["Seoyeon", "Jiwoo", "Hayoon", "Minseo", "Chaewon", "Yuna", "Soojin", "Hyejin", "Eunbi", "Nayeon"],
    },
    last: ["Kim", "Lee", "Park", "Choi", "Jung", "Kang", "Cho", "Yoon", "Jang", "Lim", "Han", "Oh", "Seo", "Shin", "Kwon", "Hwang"],
  },
  Chinese: {
    label: "Chinese",
    first: {
      m: ["Wei", "Jun", "Hao", "Ming", "Lei", "Bo", "Feng", "Jian", "Tao", "Xuan"],
      f: ["Mei", "Lan", "Xiu", "Jing", "Li", "Yan", "Hui", "Qing", "Rui", "Xia"],
    },
    last: ["Wang", "Li", "Zhang", "Liu", "Chen", "Yang", "Huang", "Zhao", "Wu", "Zhou", "Xu", "Sun", "Ma", "Zhu", "Hu", "Guo"],
  },
  Arabic: {
    label: "Arabic",
    first: {
      m: ["Amir", "Hassan", "Malik", "Omar", "Zayn", "Khalid", "Yusuf", "Ibrahim", "Tariq", "Sami", "Karim", "Adam"],
      f: ["Aaliyah", "Farah", "Layla", "Nadia", "Samira", "Amira", "Huda", "Lina", "Maryam", "Noor", "Salma", "Yasmin"],
    },
    last: ["Abbas", "Darwish", "Farouk", "Haddad", "Khalil", "Mansour", "Nasser", "Rahman", "Saleh", "Youssef", "Aziz", "Karam", "Habib", "Suleiman"],
  },
  Turkish: {
    label: "Turkish",
    first: {
      m: ["Emre", "Mehmet", "Mustafa", "Ahmet", "Can", "Kerem", "Burak", "Deniz", "Eren", "Yusuf"],
      f: ["Elif", "Zeynep", "Defne", "Aylin", "Selin", "Merve", "Esra", "Derya", "Azra", "Melis"],
    },
    last: ["Yılmaz", "Kaya", "Demir", "Şahin", "Çelik", "Yıldız", "Yıldırım", "Öztürk", "Aydın", "Arslan", "Doğan", "Kılıç"],
  },
  Spanish: {
    label: "Spanish",
    first: {
      m: ["Carlos", "Diego", "Javier", "Mateo", "Alejandro", "Andres", "Emilio", "Luis", "Miguel", "Pablo", "Rafael", "Sergio"],
      f: ["Alma", "Elena", "Isabella", "Lucia", "Sofia", "Valentina", "Carmen", "Gabriela", "Paula", "Rosa", "Marta", "Natalia"],
    },
    last: ["Alonso", "Castillo", "Cruz", "Fernandez", "Garcia", "Gomez", "Herrera", "Lopez", "Martinez", "Morales", "Reyes", "Vega", "Ramos", "Ortega", "Delgado", "Romero"],
  },
  Italian: {
    label: "Italian",
    first: {
      m: ["Luca", "Marco", "Alessandro", "Matteo", "Lorenzo", "Davide", "Simone", "Andrea", "Francesco", "Giovanni"],
      f: ["Giulia", "Sofia", "Chiara", "Francesca", "Alessia", "Martina", "Elena", "Sara", "Valentina", "Aurora"],
    },
    last: ["Rossi", "Russo", "Ferrari", "Esposito", "Bianchi", "Romano", "Colombo", "Ricci", "Marino", "Greco", "Bruno", "Gallo", "Conti", "De Luca"],
  },
  French: {
    label: "French",
    first: {
      m: ["Lucas", "Hugo", "Louis", "Gabriel", "Jules", "Raphael", "Arthur", "Theo", "Nathan", "Adam"],
      f: ["Camille", "Chloe", "Manon", "Lea", "Juliette", "Emma", "Louise", "Alice", "Ines", "Zoe"],
    },
    last: ["Martin", "Bernard", "Dubois", "Thomas", "Robert", "Richard", "Petit", "Durand", "Leroy", "Moreau", "Simon", "Laurent", "Lefebvre", "Michel"],
  },
  German: {
    label: "German",
    first: {
      m: ["Lukas", "Felix", "Jonas", "Maximilian", "Paul", "Leon", "Finn", "Elias", "Noah", "Ben"],
      f: ["Anna", "Lena", "Mia", "Emma", "Hannah", "Sophie", "Marie", "Laura", "Julia", "Clara"],
    },
    last: ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann", "Bauer", "Koch", "Richter", "Klein"],
  },
  Nordic: {
    label: "Nordic",
    first: {
      m: ["Erik", "Lars", "Magnus", "Nils", "Sven", "Anders", "Bjorn", "Emil", "Henrik", "Jonas"],
      f: ["Astrid", "Freya", "Ingrid", "Sigrid", "Elsa", "Maja", "Linnea", "Karin", "Helga", "Solveig"],
    },
    last: ["Andersson", "Johansson", "Karlsson", "Nilsson", "Eriksson", "Larsson", "Olsen", "Hansen", "Nielsen", "Berg", "Lund", "Dahl"],
  },
  Russian: {
    label: "Russian",
    first: {
      m: ["Ivan", "Dmitri", "Alexei", "Sergei", "Nikolai", "Mikhail", "Pavel", "Andrei", "Viktor", "Yuri"],
      f: ["Anastasia", "Ekaterina", "Natalia", "Olga", "Svetlana", "Irina", "Tatiana", "Maria", "Anna", "Ksenia"],
    },
    last: ["Ivanov", "Smirnov", "Kuznetsov", "Popov", "Vasiliev", "Petrov", "Sokolov", "Mikhailov", "Novikov", "Fedorov", "Morozov", "Volkov"],
  },
  Nigerian: {
    label: "Nigerian",
    first: {
      m: ["Chinedu", "Emeka", "Tunde", "Femi", "Obinna", "Adewale", "Segun", "Chidi", "Kunle", "Ifeanyi"],
      f: ["Ngozi", "Amara", "Folake", "Chiamaka", "Adaeze", "Funmi", "Yetunde", "Zainab", "Bolanle", "Nneka"],
    },
    last: ["Adeyemi", "Okafor", "Balogun", "Eze", "Okonkwo", "Adebayo", "Nwosu", "Olawale", "Chukwu", "Ibrahim", "Bello", "Ogundipe"],
  },
  Brazilian: {
    label: "Brazilian",
    first: {
      m: ["Gabriel", "Lucas", "Matheus", "Rafael", "Thiago", "Bruno", "Felipe", "Gustavo", "Pedro", "Vinicius"],
      f: ["Ana", "Beatriz", "Camila", "Fernanda", "Juliana", "Larissa", "Mariana", "Rafaela", "Bianca", "Luiza"],
    },
    last: ["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Almeida", "Costa", "Gomes", "Martins", "Araujo", "Lima"],
  },
  Fantasy: {
    label: "Fantasy",
    first: {
      m: ["Aldric", "Bran", "Cedric", "Draven", "Eron", "Faelan", "Garrick", "Kael", "Lorcan", "Thorne", "Varian", "Zephyr"],
      f: ["Aeliana", "Brielle", "Celeste", "Elara", "Faye", "Isolde", "Lyra", "Nimue", "Rowena", "Seraphina", "Thalia", "Vesper"],
    },
    last: ["Ashvale", "Blackwood", "Duskbane", "Emberfall", "Frostmere", "Greymoor", "Ironwood", "Nightshade", "Ravenscroft", "Silvermist", "Stormrider", "Thornfield"],
  },
  "Sci-Fi": {
    label: "Sci-Fi",
    first: {
      m: ["Axl", "Cael", "Dax", "Jax", "Kael", "Neo", "Orion", "Rook", "Silas", "Zane"],
      f: ["Astra", "Cyra", "Echo", "Juno", "Lyra", "Nova", "Nyx", "Sera", "Vela", "Zia"],
    },
    last: ["Arclight", "Cipher", "Deltara", "Flux", "Helix", "Ionis", "Kestrel", "Nebula", "Orionis", "Quasar", "Vector", "Zenith", "Vortex", "Stellaris"],
  },
};

const POOL_IDS = Object.keys(POOLS);
const LETTERS = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => letter);

const DEFAULTS: Settings = {
  pools: ["Global"],
  gender: "any",
  firstInitial: "Any",
  lastInitial: "Any",
  count: 12,
  seed: "",
  middle: "none",
  hyphenate: false,
  order: "first-last",
  caseStyle: "title",
  numbering: false,
  format: "text",
  separator: "newline",
};

const KEY_SETTINGS = "namegen:settings:v2";
const KEY_FAVORITES = "namegen:favorites:v1";
const KEY_HISTORY = "namegen:history:v1";

const SEED_WORDS = [
  "amber", "cedar", "cobalt", "delta", "ember", "frost", "glade", "harbor",
  "indigo", "jasper", "kite", "lumen", "maple", "nova", "onyx", "pearl",
  "quartz", "raven", "solar", "tide", "umber", "violet", "willow", "xenon",
  "yarrow", "zephyr",
];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function makeRandom(seed: string): () => number {
  if (!seed.trim()) return Math.random;
  let state = 2166136261;
  for (const character of seed) {
    state = Math.imul(state ^ character.charCodeAt(0), 16777619);
  }
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed(): string {
  const word = () => SEED_WORDS[Math.floor(Math.random() * SEED_WORDS.length)];
  return `${word()}-${word()}-${Math.floor(Math.random() * 900 + 100)}`;
}

function applyCase(value: string, style: CaseStyle): string {
  if (style === "upper") return value.toLocaleUpperCase();
  if (style === "lower") return value.toLocaleLowerCase();
  return value
    .split(" ")
    .map((word) => (word ? word.charAt(0).toLocaleUpperCase() + word.slice(1) : word))
    .join(" ");
}

function formatPerson(
  person: Person,
  options: Pick<Settings, "order" | "caseStyle">,
): string {
  const middle = person.middle
    ? person.middle.length === 1
      ? `${person.middle}.`
      : person.middle
    : "";
  const full =
    options.order === "last-first"
      ? `${person.last}, ${[person.first, middle].filter(Boolean).join(" ")}`
      : [person.first, middle, person.last].filter(Boolean).join(" ");
  return applyCase(full, options.caseStyle);
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function joinNames(names: string[], separator: Separator): string {
  if (separator === "bullet") return names.map((name) => `- ${name}`).join("\n");
  const glue = separator === "comma" ? ", " : separator === "semicolon" ? "; " : "\n";
  return names.join(glue);
}

function sanitizeSettings(input: Partial<Settings>): Settings {
  const merged: Settings = { ...DEFAULTS, ...input };
  const pools = Array.isArray(merged.pools)
    ? merged.pools.filter((id) => typeof id === "string" && POOL_IDS.includes(id))
    : [];
  const count = Number(merged.count);
  const validInitial = (value: unknown): string =>
    typeof value === "string" && (value === "Any" || /^[A-Z]$/.test(value))
      ? value
      : "Any";
  return {
    ...merged,
    pools: pools.length ? Array.from(new Set(pools)) : [...DEFAULTS.pools],
    count: Number.isFinite(count) ? clamp(Math.round(count), 1, 200) : DEFAULTS.count,
    gender: merged.gender === "m" || merged.gender === "f" ? merged.gender : "any",
    firstInitial: validInitial(merged.firstInitial),
    lastInitial: validInitial(merged.lastInitial),
    seed: typeof merged.seed === "string" ? merged.seed.slice(0, 64) : "",
    middle: ["none", "initial", "full"].includes(merged.middle) ? merged.middle : "none",
    hyphenate: Boolean(merged.hyphenate),
    order: merged.order === "last-first" ? "last-first" : "first-last",
    caseStyle: ["title", "upper", "lower"].includes(merged.caseStyle)
      ? merged.caseStyle
      : "title",
    numbering: Boolean(merged.numbering),
    format: ["text", "csv", "json", "markdown"].includes(merged.format)
      ? merged.format
      : "text",
    separator: ["newline", "comma", "semicolon", "bullet"].includes(merged.separator)
      ? merged.separator
      : "newline",
  };
}

function fallbackCopy(value: string): boolean {
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function downloadValue(value: string, filename: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([value], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const STYLES = `
.rn-root{
  --rn-accent:#ff5a1f;
  --rn-accent-strong:#e64a14;
  --rn-accent-soft:rgba(255,90,31,.16);
  --rn-line:rgba(128,128,128,.24);
  --rn-fill:rgba(128,128,128,.06);
  --rn-fill-strong:rgba(128,128,128,.12);
  --rn-muted:rgba(128,128,128,.95);
  --rn-danger:#dc2626;
  --rn-success:#16a34a;
  display:grid;gap:16px;font-size:14px;line-height:1.5;color:inherit;
}
@supports (color:color-mix(in oklab,red,blue)){
  .rn-root{
    --rn-line:color-mix(in oklab,currentColor 16%,transparent);
    --rn-fill:color-mix(in oklab,currentColor 6%,transparent);
    --rn-fill-strong:color-mix(in oklab,currentColor 11%,transparent);
    --rn-muted:color-mix(in oklab,currentColor 58%,transparent);
    --rn-danger:color-mix(in oklab,#dc2626 82%,currentColor);
    --rn-success:color-mix(in oklab,#16a34a 82%,currentColor);
  }
}
.rn-root *{box-sizing:border-box}
.rn-topbar{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px}
.rn-eyebrow{font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:800;color:var(--rn-accent)}
.rn-sub{margin:4px 0 0;font-size:13px;color:var(--rn-muted);max-width:64ch}
.rn-pill{display:inline-flex;align-items:center;gap:8px;padding:7px 13px;border-radius:999px;border:1px solid var(--rn-line);background:var(--rn-fill);font-size:12px;font-weight:700;white-space:nowrap}
.rn-pill-dot{width:7px;height:7px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.2)}
.rn-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.rn-stat{padding:12px 14px;border-radius:14px;border:1px solid var(--rn-line);background:var(--rn-fill)}
.rn-stat-label{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;font-weight:800;color:var(--rn-muted)}
.rn-stat-value{font-size:19px;font-weight:800;font-variant-numeric:tabular-nums;margin-top:2px}
.rn-layout{display:grid;grid-template-columns:minmax(0,390px) minmax(0,1fr);gap:16px;align-items:start}
.rn-col{display:grid;gap:14px;min-width:0}
.rn-card{border:1px solid var(--rn-line);border-radius:16px;background:var(--rn-fill);padding:16px;display:grid;gap:12px;min-width:0}
.rn-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.rn-card-head h3{margin:0;font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
.rn-mini-actions{display:flex;gap:4px;flex-wrap:wrap}
.rn-link{border:0;background:transparent;color:var(--rn-accent);font:inherit;font-size:11.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;cursor:pointer;padding:4px 6px;border-radius:7px}
.rn-link:hover:not(:disabled){background:var(--rn-accent-soft)}
.rn-link:disabled{opacity:.45;cursor:not-allowed}
.rn-field{display:grid;gap:6px}
.rn-label{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--rn-muted)}
.rn-label b{color:var(--rn-accent);font-variant-numeric:tabular-nums}
.rn-input,.rn-select{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--rn-line);background:var(--rn-fill-strong);color:inherit;font:inherit;font-size:13px;transition:border-color .15s,box-shadow .15s}
.rn-input::placeholder{color:var(--rn-muted)}
.rn-input:focus,.rn-select:focus{outline:none;border-color:var(--rn-accent);box-shadow:0 0 0 3px var(--rn-accent-soft)}
.rn-select{cursor:pointer}
.rn-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.rn-chips{display:flex;flex-wrap:wrap;gap:7px}
.rn-chip{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;border:1px solid var(--rn-line);background:transparent;color:inherit;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;transition:.16s ease}
.rn-chip:hover{border-color:var(--rn-accent);color:var(--rn-accent)}
.rn-chip.is-on{background:var(--rn-accent);border-color:var(--rn-accent);color:#fff;box-shadow:0 8px 18px -10px rgba(255,90,31,.9)}
.rn-chip .rn-chip-x{opacity:.65;font-weight:900}
.rn-seg{display:flex;gap:3px;padding:3px;border-radius:11px;border:1px solid var(--rn-line);background:var(--rn-fill-strong);width:100%}
.rn-seg button{flex:1;padding:7px 6px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;transition:.15s}
.rn-seg button:hover{color:var(--rn-accent)}
.rn-seg button.is-on{background:var(--rn-accent);color:#fff}
.rn-range{-webkit-appearance:none;appearance:none;width:100%;height:6px;border-radius:999px;background:var(--rn-line);outline:none;margin:8px 0 2px}
.rn-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;border-radius:50%;background:var(--rn-accent);box-shadow:0 2px 8px rgba(15,23,42,.35);cursor:pointer;border:0}
.rn-range::-moz-range-thumb{width:18px;height:18px;border:0;border-radius:50%;background:var(--rn-accent);box-shadow:0 2px 8px rgba(15,23,42,.35);cursor:pointer}
.rn-range:focus-visible{box-shadow:0 0 0 3px var(--rn-accent-soft)}
.rn-switch{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 0}
.rn-switch span{font-size:12.5px;font-weight:700}
.rn-switch small{display:block;font-size:11px;font-weight:500;color:var(--rn-muted)}
.rn-toggle{position:relative;flex:0 0 auto;width:42px;height:23px;border-radius:999px;border:1px solid var(--rn-line);background:var(--rn-fill-strong);cursor:pointer;transition:.18s}
.rn-toggle::after{content:"";position:absolute;top:2px;left:2px;width:17px;height:17px;border-radius:50%;background:currentColor;opacity:.5;transition:.18s}
.rn-toggle.is-on{background:var(--rn-accent);border-color:var(--rn-accent)}
.rn-toggle.is-on::after{left:21px;background:#fff;opacity:1}
.rn-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:11px 16px;border-radius:11px;border:1px solid transparent;background:var(--rn-accent);color:#fff;font:inherit;font-size:13.5px;font-weight:800;cursor:pointer;transition:.16s ease}
.rn-btn:hover:not(:disabled){transform:translateY(-1px)}
.rn-btn:not(.rn-btn-ghost):hover:not(:disabled){background:var(--rn-accent-strong)}
.rn-btn:active:not(:disabled){transform:translateY(0)}
.rn-btn:disabled{opacity:.45;cursor:not-allowed}
.rn-btn-ghost{background:var(--rn-fill-strong);border-color:var(--rn-line);color:inherit;font-weight:700}
.rn-btn-ghost:hover:not(:disabled){border-color:var(--rn-accent);color:var(--rn-accent)}
.rn-btn-sm{padding:8px 12px;font-size:12px;border-radius:9px}
.rn-btn-row{display:grid;grid-template-columns:1fr auto;gap:8px}
.rn-result-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.rn-result-head h3{margin:0;font-size:15px;font-weight:800}
.rn-result-meta{font-size:12px;color:var(--rn-muted);margin-top:2px}
.rn-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rn-search{min-width:150px;flex:1 1 150px}
.rn-sort{width:auto;min-width:130px}
.rn-list{display:grid;gap:4px;max-height:420px;overflow:auto;padding-right:4px;scrollbar-width:thin}
.rn-row{display:flex;align-items:center;gap:10px;padding:7px 9px;border-radius:10px;border:1px solid transparent;transition:.14s}
.rn-row:hover,.rn-row:focus-within{background:var(--rn-fill-strong);border-color:var(--rn-line)}
.rn-row-index{width:26px;flex:0 0 auto;text-align:right;font-size:11px;font-weight:700;color:var(--rn-muted);font-variant-numeric:tabular-nums}
.rn-row-name{flex:1;min-width:0;font-size:14px;font-weight:600;overflow-wrap:anywhere}
.rn-row-actions{display:flex;gap:2px;flex:0 0 auto;opacity:0;transition:opacity .14s}
.rn-row:hover .rn-row-actions,.rn-row:focus-within .rn-row-actions{opacity:1}
.rn-icon{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--rn-muted);font-size:14px;line-height:1;cursor:pointer;transition:.14s}
.rn-icon:hover{background:var(--rn-fill);border-color:var(--rn-line);color:var(--rn-accent)}
.rn-icon.is-on{color:#f59e0b}
.rn-empty{display:grid;place-items:center;gap:6px;padding:36px 16px;border-radius:12px;border:1px dashed var(--rn-line);text-align:center;color:var(--rn-muted)}
.rn-empty strong{font-size:14px;color:inherit}
.rn-empty span{font-size:12.5px;max-width:42ch}
.rn-textarea{width:100%;min-height:120px;resize:vertical;padding:12px;border-radius:11px;border:1px solid var(--rn-line);background:var(--rn-fill-strong);color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.6}
.rn-textarea:focus{outline:none;border-color:var(--rn-accent);box-shadow:0 0 0 3px var(--rn-accent-soft)}
.rn-msg{margin:0;padding:9px 12px;border-radius:10px;font-size:12.5px;font-weight:700;border:1px solid transparent}
.rn-msg.is-ok{background:rgba(34,197,94,.12);border-color:rgba(34,197,94,.3);color:var(--rn-success)}
.rn-msg.is-error{background:rgba(220,38,38,.12);border-color:rgba(220,38,38,.32);color:var(--rn-danger)}
.rn-muted{color:var(--rn-muted);font-size:12.5px;margin:0}
.rn-hint{font-size:11.5px;color:var(--rn-muted);margin:0}
.rn-history{display:grid;gap:6px}
.rn-history-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;border:1px solid var(--rn-line);background:transparent;font-size:12.5px}
.rn-history-item div{flex:1;min-width:0}
.rn-history-item b{display:block;font-size:12.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rn-history-item span{color:var(--rn-muted);font-size:11.5px}
.rn-kbd{display:inline-block;padding:1px 6px;border-radius:5px;border:1px solid var(--rn-line);background:var(--rn-fill-strong);font-family:ui-monospace,Menlo,monospace;font-size:11px;font-weight:700}
@media (max-width:960px){
  .rn-layout{grid-template-columns:1fr}
  .rn-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (hover:none){
  .rn-row-actions{opacity:1}
}
`;

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function RandomNameGenerator() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [people, setPeople] = useState<Person[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"generated" | "az">("generated");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [hydrated, setHydrated] = useState(false);

  /* ----------------------------- hydrate ---------------------------- */

  useEffect(() => {
    try {
      const rawSettings = window.localStorage.getItem(KEY_SETTINGS);
      if (rawSettings) {
        setSettings(sanitizeSettings(JSON.parse(rawSettings) as Partial<Settings>));
      }
      const rawFavorites = window.localStorage.getItem(KEY_FAVORITES);
      if (rawFavorites) {
        const parsed = JSON.parse(rawFavorites);
        if (Array.isArray(parsed)) {
          setFavorites(parsed.filter((item): item is string => typeof item === "string").slice(0, 400));
        }
      }
      const rawHistory = window.localStorage.getItem(KEY_HISTORY);
      if (rawHistory) {
        const parsed = JSON.parse(rawHistory);
        if (Array.isArray(parsed)) setHistory(parsed.slice(0, 6) as HistoryEntry[]);
      }
    } catch {
      /* ignore corrupted storage */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings));
    } catch {
      /* storage full or blocked */
    }
  }, [settings, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(KEY_FAVORITES, JSON.stringify(favorites));
    } catch {
      /* ignore */
    }
  }, [favorites, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(KEY_HISTORY, JSON.stringify(history));
    } catch {
      /* ignore */
    }
  }, [history, hydrated]);

  /* ----------------------------- derived ---------------------------- */

  const update = (patch: Partial<Settings>) =>
    setSettings((previous) => ({ ...previous, ...patch }));

  const activePools = useMemo(
    () => settings.pools.map((id) => POOLS[id]).filter((pool): pool is Pool => Boolean(pool)),
    [settings.pools],
  );

  const firstPool = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const pool of activePools) {
      const list =
        settings.gender === "m"
          ? pool.first.m
          : settings.gender === "f"
            ? pool.first.f
            : [...pool.first.m, ...pool.first.f];
      for (const name of list) {
        if (!seen.has(name)) {
          seen.add(name);
          out.push(name);
        }
      }
    }
    return out;
  }, [activePools, settings.gender]);

  const lastPool = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const pool of activePools) {
      for (const name of pool.last) {
        if (!seen.has(name)) {
          seen.add(name);
          out.push(name);
        }
      }
    }
    return out;
  }, [activePools]);

  const filteredFirsts = useMemo(
    () =>
      settings.firstInitial === "Any"
        ? firstPool
        : firstPool.filter((name) =>
            name.toLocaleUpperCase().startsWith(settings.firstInitial),
          ),
    [firstPool, settings.firstInitial],
  );

  const filteredLasts = useMemo(
    () =>
      settings.lastInitial === "Any"
        ? lastPool
        : lastPool.filter((name) =>
            name.toLocaleUpperCase().startsWith(settings.lastInitial),
          ),
    [lastPool, settings.lastInitial],
  );

  const combinations = filteredFirsts.length * filteredLasts.length;
  const maxCount = Math.max(1, Math.min(200, combinations));

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    let list = people.map((person) => ({
      person,
      name: formatPerson(person, settings),
    }));
    if (needle) {
      list = list.filter((item) => item.name.toLocaleLowerCase().includes(needle));
    }
    if (sort === "az") {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [people, settings, query, sort]);

  const outputText = useMemo(() => {
    if (!visible.length) return "";
    if (settings.format === "csv") {
      return [
        "First name,Middle name,Last name,Full name",
        ...visible.map(({ person, name }) =>
          [
            csvCell(person.first),
            csvCell(person.middle),
            csvCell(person.last),
            csvCell(name),
          ].join(","),
        ),
      ].join("\n");
    }
    if (settings.format === "json") {
      return JSON.stringify(
        visible.map(({ person, name }) => ({
          first: person.first,
          middle: person.middle || null,
          last: person.last,
          fullName: name,
        })),
        null,
        2,
      );
    }
    if (settings.format === "markdown") {
      return visible.map(({ name }) => `- ${name}`).join("\n");
    }
    const lines = visible.map(({ name }, index) =>
      settings.numbering ? `${index + 1}. ${name}` : name,
    );
    return joinNames(lines, settings.separator);
  }, [visible, settings]);

  /* ----------------------------- actions ---------------------------- */

  function togglePool(id: string) {
    setError("");
    setMessage("");
    if (settings.pools.includes(id) && settings.pools.length === 1) {
      setError("Keep at least one name pool selected.");
      return;
    }
    setSettings((previous) => {
      const has = previous.pools.includes(id);
      return {
        ...previous,
        pools: has ? previous.pools.filter((item) => item !== id) : [...previous.pools, id],
      };
    });
  }

  function selectAllPools() {
    update({ pools: [...POOL_IDS] });
    setError("");
  }

  function generate() {
    setError("");
    setMessage("");
    if (!settings.pools.length) {
      setError("Pick at least one name pool to begin.");
      return;
    }
    if (!filteredFirsts.length || !filteredLasts.length) {
      setPeople([]);
      setError(
        "No names in the selected pools match those initial filters. Try “Any” or another letter.",
      );
      return;
    }
    const total = filteredFirsts.length * filteredLasts.length;
    const target = clamp(settings.count, 1, Math.min(200, total));
    const random = makeRandom(settings.seed);
    const seen = new Set<string>();
    const result: Person[] = [];
    let guard = 0;
    const guardLimit = target * 80 + 400;

    while (result.length < target && guard < guardLimit) {
      guard += 1;
      const first = filteredFirsts[Math.floor(random() * filteredFirsts.length)];
      const lastA = filteredLasts[Math.floor(random() * filteredLasts.length)];
      let last = lastA;
      if (settings.hyphenate && filteredLasts.length > 1) {
        const lastB = filteredLasts[Math.floor(random() * filteredLasts.length)];
        if (lastB !== lastA) last = `${lastA}-${lastB}`;
      }
      let middle = "";
      if (settings.middle === "initial") {
        middle = String.fromCharCode(65 + Math.floor(random() * 26));
      } else if (settings.middle === "full" && firstPool.length > 1) {
        let candidate = firstPool[Math.floor(random() * firstPool.length)];
        if (candidate === first) {
          candidate = firstPool[(firstPool.indexOf(candidate) + 1) % firstPool.length];
        }
        middle = candidate;
      }
      const key = `${first}|${middle}|${last}`.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ id: makeId(), first, middle, last });
    }

    if (!result.length) {
      setError("Could not build a fresh batch. Widen your filters and try again.");
      return;
    }

    setPeople(result);
    setQuery("");
    setMessage(
      `${result.length} distinct name${result.length === 1 ? "" : "s"} generated${
        settings.seed.trim() ? ` with the seed “${settings.seed.trim()}”` : ""
      }.`,
    );

    const entry: HistoryEntry = {
      id: makeId(),
      at: Date.now(),
      seed: settings.seed,
      settings: { ...settings },
      people: result,
    };
    setHistory((previous) => [entry, ...previous].slice(0, 6));
  }

  function reroll(id: string) {
    setError("");
    if (!filteredFirsts.length || !filteredLasts.length) return;
    const taken = new Set(
      people.map((person) =>
        `${person.first}|${person.middle}|${person.last}`.toLocaleLowerCase(),
      ),
    );
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const first = filteredFirsts[Math.floor(Math.random() * filteredFirsts.length)];
      const lastA = filteredLasts[Math.floor(Math.random() * filteredLasts.length)];
      let last = lastA;
      if (settings.hyphenate && filteredLasts.length > 1) {
        const lastB = filteredLasts[Math.floor(Math.random() * filteredLasts.length)];
        if (lastB !== lastA) last = `${lastA}-${lastB}`;
      }
      let middle = "";
      if (settings.middle === "initial") {
        middle = String.fromCharCode(65 + Math.floor(Math.random() * 26));
      } else if (settings.middle === "full" && firstPool.length > 1) {
        let candidate = firstPool[Math.floor(Math.random() * firstPool.length)];
        if (candidate === first) {
          candidate = firstPool[(firstPool.indexOf(candidate) + 1) % firstPool.length];
        }
        middle = candidate;
      }
      const key = `${first}|${middle}|${last}`.toLocaleLowerCase();
      if (taken.has(key)) continue;
      setPeople((previous) =>
        previous.map((person) =>
          person.id === id ? { id, first, middle, last } : person,
        ),
      );
      return;
    }
    setError("Could not find a fresh combination — widen your filters.");
  }

  async function copyValue(value: string, label: string) {
    setError("");
    setMessage("");
    if (!value.trim()) {
      setError("Nothing to copy yet — generate a batch first.");
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setMessage(`${label} copied to clipboard.`);
        return;
      }
      throw new Error("Clipboard unavailable");
    } catch {
      if (fallbackCopy(value)) {
        setMessage(`${label} copied to clipboard.`);
      } else {
        setError(
          "Your browser blocked clipboard access. Select the preview text and copy it manually.",
        );
      }
    }
  }

  function downloadAll() {
    if (!visible.length) return;
    const ext =
      settings.format === "text" ? "txt" : settings.format === "markdown" ? "md" : settings.format;
    const mime =
      settings.format === "csv"
        ? "text/csv;charset=utf-8"
        : settings.format === "json"
          ? "application/json;charset=utf-8"
          : "text/plain;charset=utf-8";
    const slug = (settings.seed.trim() || "random")
      .replace(/[^a-z0-9-_]+/gi, "-")
      .slice(0, 40);
    downloadValue(outputText, `name-ideas-${slug}.${ext}`, mime);
    setError("");
    setMessage(`Downloaded ${visible.length} names as ${ext.toUpperCase()}.`);
  }

  function toggleFavorite(name: string) {
    setFavorites((previous) =>
      previous.includes(name)
        ? previous.filter((item) => item !== name)
        : [...previous, name],
    );
  }

  function downloadFavorites() {
    if (!favorites.length) return;
    downloadValue(
      favorites.join("\n"),
      "favourite-names.txt",
      "text/plain;charset=utf-8",
    );
    setMessage(`Downloaded ${favorites.length} favourites.`);
  }

  function restore(entry: HistoryEntry) {
    setSettings(sanitizeSettings(entry.settings));
    setPeople(entry.people);
    setQuery("");
    setError("");
    setMessage(
      `Restored a batch of ${entry.people.length} names from ${new Date(
        entry.at,
      ).toLocaleString()}.`,
    );
  }

  function reset() {
    setSettings(DEFAULTS);
    setPeople([]);
    setQuery("");
    setSort("generated");
    setMessage("");
    setError("");
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      generate();
    }
  }

  /* ------------------------------ view ------------------------------ */

  return (
    <ToolShell title="Random Name Generator" onReset={reset} wide>
      <div className="rn-root" onKeyDown={handleKeyDown}>
        <style>{STYLES}</style>

        <div className="rn-topbar">
          <div>
            <span className="rn-eyebrow">Name Lab · Pro</span>
            <p className="rn-sub">
              {POOL_IDS.length} curated name pools, gender filters, middle names,
              hyphenated surnames, repeatable seeds and one-click TXT / CSV / JSON / Markdown
              exports — all processed inside your browser.
            </p>
          </div>
          <span className="rn-pill">
            <span className="rn-pill-dot" />
            No account · No upload
          </span>
        </div>

        <div className="rn-stats">
          <div className="rn-stat">
            <div className="rn-stat-label">Pools</div>
            <div className="rn-stat-value">{settings.pools.length}</div>
          </div>
          <div className="rn-stat">
            <div className="rn-stat-label">First names</div>
            <div className="rn-stat-value">{filteredFirsts.length}</div>
          </div>
          <div className="rn-stat">
            <div className="rn-stat-label">Combinations</div>
            <div className="rn-stat-value">{combinations.toLocaleString()}</div>
          </div>
          <div className="rn-stat">
            <div className="rn-stat-label">Generated</div>
            <div className="rn-stat-value">{people.length}</div>
          </div>
        </div>

        <div className="rn-layout">
          {/* ------------------------- settings ------------------------- */}
          <div className="rn-col">
            <section className="rn-card" aria-label="Name pools">
              <div className="rn-card-head">
                <h3>Name pools</h3>
                <div className="rn-mini-actions">
                  <button type="button" className="rn-link" onClick={selectAllPools}>
                    Select all
                  </button>
                  <button
                    type="button"
                    className="rn-link"
                    onClick={() => update({ pools: [...DEFAULTS.pools] })}
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="rn-chips">
                {POOL_IDS.map((id) => {
                  const active = settings.pools.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`rn-chip${active ? " is-on" : ""}`}
                      aria-pressed={active}
                      onClick={() => togglePool(id)}
                    >
                      {POOLS[id].label}
                    </button>
                  );
                })}
              </div>
              <p className="rn-hint">
                Combine pools to mix cultural styles in a single batch.
              </p>
            </section>

            <section className="rn-card" aria-label="Identity filters">
              <div className="rn-card-head">
                <h3>Identity filters</h3>
              </div>
              <div className="rn-field">
                <span className="rn-label">First-name style</span>
                <div className="rn-seg" role="group" aria-label="First-name style">
                  {([
                    ["any", "Any"],
                    ["f", "Feminine"],
                    ["m", "Masculine"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={settings.gender === value ? "is-on" : ""}
                      aria-pressed={settings.gender === value}
                      onClick={() => update({ gender: value })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rn-grid-2">
                <label className="rn-field">
                  <span className="rn-label">First initial</span>
                  <select
                    className="rn-select"
                    value={settings.firstInitial}
                    onChange={(event) => update({ firstInitial: event.target.value })}
                  >
                    <option>Any</option>
                    {LETTERS.map((letter) => (
                      <option key={letter}>{letter}</option>
                    ))}
                  </select>
                </label>
                <label className="rn-field">
                  <span className="rn-label">Last initial</span>
                  <select
                    className="rn-select"
                    value={settings.lastInitial}
                    onChange={(event) => update({ lastInitial: event.target.value })}
                  >
                    <option>Any</option>
                    {LETTERS.map((letter) => (
                      <option key={letter}>{letter}</option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            <section className="rn-card" aria-label="Batch settings">
              <div className="rn-card-head">
                <h3>Batch &amp; seed</h3>
                <span className="rn-hint">{maxCount} max</span>
              </div>
              <div className="rn-field">
                <span className="rn-label">
                  How many names <b>{clamp(settings.count, 1, maxCount)}</b>
                </span>
                <input
                  className="rn-range"
                  type="range"
                  min={1}
                  max={maxCount}
                  value={clamp(settings.count, 1, maxCount)}
                  onChange={(event) => update({ count: Number(event.target.value) })}
                  aria-label="Number of names"
                />
                <input
                  className="rn-input"
                  type="number"
                  min={1}
                  max={200}
                  value={settings.count}
                  onChange={(event) => {
                    const next = Number.parseInt(event.target.value, 10);
                    update({ count: Number.isNaN(next) ? 1 : clamp(next, 1, 200) });
                  }}
                  aria-label="Exact number of names"
                />
              </div>
              <div className="rn-field">
                <span className="rn-label">
                  Repeatable seed <span className="rn-hint">optional</span>
                </span>
                <input
                  className="rn-input"
                  maxLength={64}
                  value={settings.seed}
                  onChange={(event) => update({ seed: event.target.value })}
                  placeholder="e.g. character-set-04"
                />
                <div className="rn-btn-row">
                  <button
                    type="button"
                    className="rn-btn rn-btn-ghost rn-btn-sm"
                    onClick={() => update({ seed: randomSeed() })}
                  >
                    🎲 Random seed
                  </button>
                  <button
                    type="button"
                    className="rn-btn rn-btn-ghost rn-btn-sm"
                    onClick={() => void copyValue(settings.seed, "Seed")}
                    disabled={!settings.seed.trim()}
                  >
                    Copy
                  </button>
                </div>
                <p className="rn-hint">
                  Same seed + same settings = same batch, every time.
                </p>
              </div>
            </section>

            <section className="rn-card" aria-label="Style and export options">
              <div className="rn-card-head">
                <h3>Style &amp; export</h3>
              </div>
              <div className="rn-grid-2">
                <label className="rn-field">
                  <span className="rn-label">Middle name</span>
                  <select
                    className="rn-select"
                    value={settings.middle}
                    onChange={(event) =>
                      update({ middle: event.target.value as MiddleMode })
                    }
                  >
                    <option value="none">None</option>
                    <option value="initial">Initial</option>
                    <option value="full">Full name</option>
                  </select>
                </label>
                <label className="rn-field">
                  <span className="rn-label">Name order</span>
                  <select
                    className="rn-select"
                    value={settings.order}
                    onChange={(event) => update({ order: event.target.value as Order })}
                  >
                    <option value="first-last">First Last</option>
                    <option value="last-first">Last, First</option>
                  </select>
                </label>
                <label className="rn-field">
                  <span className="rn-label">Letter case</span>
                  <select
                    className="rn-select"
                    value={settings.caseStyle}
                    onChange={(event) =>
                      update({ caseStyle: event.target.value as CaseStyle })
                    }
                  >
                    <option value="title">Title Case</option>
                    <option value="upper">UPPER CASE</option>
                    <option value="lower">lower case</option>
                  </select>
                </label>
                <label className="rn-field">
                  <span className="rn-label">Export format</span>
                  <select
                    className="rn-select"
                    value={settings.format}
                    onChange={(event) => update({ format: event.target.value as Format })}
                  >
                    <option value="text">Plain text</option>
                    <option value="csv">CSV</option>
                    <option value="json">JSON</option>
                    <option value="markdown">Markdown</option>
                  </select>
                </label>
              </div>

              {settings.format === "text" && (
                <label className="rn-field">
                  <span className="rn-label">Separator</span>
                  <select
                    className="rn-select"
                    value={settings.separator}
                    onChange={(event) =>
                      update({ separator: event.target.value as Separator })
                    }
                  >
                    <option value="newline">One per line</option>
                    <option value="comma">Comma separated</option>
                    <option value="semicolon">Semicolon separated</option>
                    <option value="bullet">Bullet list</option>
                  </select>
                </label>
              )}

              <div className="rn-switch">
                <div>
                  <span>Hyphenated surnames</span>
                  <small>Combine two last names, e.g. Tanaka-Suzuki</small>
                </div>
                <button
                  type="button"
                  className={`rn-toggle${settings.hyphenate ? " is-on" : ""}`}
                  role="switch"
                  aria-checked={settings.hyphenate}
                  aria-label="Hyphenated surnames"
                  onClick={() => update({ hyphenate: !settings.hyphenate })}
                />
              </div>

              <div className="rn-switch">
                <div>
                  <span>Numbered list</span>
                  <small>Prefix each name with its position</small>
                </div>
                <button
                  type="button"
                  className={`rn-toggle${settings.numbering ? " is-on" : ""}`}
                  role="switch"
                  aria-checked={settings.numbering}
                  aria-label="Numbered list"
                  onClick={() => update({ numbering: !settings.numbering })}
                />
              </div>

              <button type="button" className="rn-btn" onClick={generate}>
                Generate names
              </button>
              <p className="rn-hint">
                Tip: press <span className="rn-kbd">⌘/Ctrl</span> +{" "}
                <span className="rn-kbd">Enter</span> to generate again.
              </p>
            </section>
          </div>

          {/* ------------------------- results -------------------------- */}
          <div className="rn-col">
            <section className="rn-card" aria-label="Generated names">
              <div className="rn-result-head">
                <div>
                  <h3>Your name ideas</h3>
                  <div className="rn-result-meta">
                    {visible.length} shown of {people.length} ·{" "}
                    {settings.seed.trim()
                      ? `seed “${settings.seed.trim()}”`
                      : "unseeded (random)"}
                  </div>
                </div>
                <div className="rn-toolbar">
                  <input
                    className="rn-input rn-search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search results…"
                    aria-label="Search generated names"
                  />
                  <select
                    className="rn-select rn-sort"
                    value={sort}
                    onChange={(event) =>
                      setSort(event.target.value as "generated" | "az")
                    }
                    aria-label="Sort results"
                  >
                    <option value="generated">As generated</option>
                    <option value="az">A → Z</option>
                  </select>
                  <button
                    type="button"
                    className="rn-btn rn-btn-ghost rn-btn-sm"
                    onClick={() => void copyValue(outputText, "Results")}
                    disabled={!visible.length}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="rn-btn rn-btn-ghost rn-btn-sm"
                    onClick={downloadAll}
                    disabled={!visible.length}
                  >
                    Download
                  </button>
                </div>
              </div>

              {visible.length ? (
                <div className="rn-list">
                  {visible.map(({ person, name }, index) => {
                    const isFavorite = favorites.includes(name);
                    return (
                      <div className="rn-row" key={person.id}>
                        <span className="rn-row-index">{index + 1}</span>
                        <span className="rn-row-name">{name}</span>
                        <div className="rn-row-actions">
                          <button
                            type="button"
                            className={`rn-icon${isFavorite ? " is-on" : ""}`}
                            title={
                              isFavorite ? "Remove from favourites" : "Save to favourites"
                            }
                            aria-label={
                              isFavorite ? "Remove from favourites" : "Save to favourites"
                            }
                            onClick={() => toggleFavorite(name)}
                          >
                            {isFavorite ? "★" : "☆"}
                          </button>
                          <button
                            type="button"
                            className="rn-icon"
                            title="Copy this name"
                            aria-label="Copy this name"
                            onClick={() => void copyValue(name, "Name")}
                          >
                            ⧉
                          </button>
                          <button
                            type="button"
                            className="rn-icon"
                            title="Reroll this name"
                            aria-label="Reroll this name"
                            onClick={() => reroll(person.id)}
                          >
                            ⟳
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rn-empty">
                  <strong>No names yet</strong>
                  <span>
                    Choose your pools and filters, then hit “Generate names”. Results appear
                    here instantly.
                  </span>
                </div>
              )}

              {visible.length > 0 && (
                <div className="rn-field">
                  <span className="rn-label">
                    Export preview · {settings.format.toUpperCase()}
                  </span>
                  <textarea
                    className="rn-textarea"
                    readOnly
                    rows={7}
                    value={outputText}
                    aria-label="Export preview"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </div>
              )}

              {error && (
                <p className="rn-msg is-error" role="alert">
                  {error}
                </p>
              )}
              {!error && message && (
                <p className="rn-msg is-ok" role="status">
                  {message}
                </p>
              )}
            </section>

            <section className="rn-card" aria-label="Favourites">
              <div className="rn-card-head">
                <h3>
                  Favourites{favorites.length ? ` · ${favorites.length}` : ""}
                </h3>
                <div className="rn-mini-actions">
                  <button
                    type="button"
                    className="rn-link"
                    onClick={() => void copyValue(favorites.join("\n"), "Favourites")}
                    disabled={!favorites.length}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="rn-link"
                    onClick={downloadFavorites}
                    disabled={!favorites.length}
                  >
                    Download
                  </button>
                  <button
                    type="button"
                    className="rn-link"
                    onClick={() => setFavorites([])}
                    disabled={!favorites.length}
                  >
                    Clear
                  </button>
                </div>
              </div>
              {favorites.length ? (
                <div className="rn-chips">
                  {favorites.map((favorite) => (
                    <button
                      key={favorite}
                      type="button"
                      className="rn-chip"
                      title="Remove from favourites"
                      onClick={() => toggleFavorite(favorite)}
                    >
                      {favorite}
                      <span className="rn-chip-x" aria-hidden>
                        ×
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="rn-muted">
                  Star any name to pin it here. Saved in your browser for next time.
                </p>
              )}
            </section>

            {history.length > 0 && (
              <section className="rn-card" aria-label="Batch history">
                <div className="rn-card-head">
                  <h3>Recent batches</h3>
                  <div className="rn-mini-actions">
                    <button
                      type="button"
                      className="rn-link"
                      onClick={() => setHistory([])}
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="rn-history">
                  {history.map((entry) => (
                    <div className="rn-history-item" key={entry.id}>
                      <div>
                        <b>
                          {entry.people.length} names ·{" "}
                          {entry.seed.trim() ? `“${entry.seed}”` : "random seed"}
                        </b>
                        <span>
                          {new Date(entry.at).toLocaleTimeString()} ·{" "}
                          {entry.settings.pools.join(", ")}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="rn-btn rn-btn-ghost rn-btn-sm"
                        onClick={() => restore(entry)}
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <p className="rn-hint">
              These curated sample lists are for brainstorming — they are not a complete or
              culturally authoritative name database.
            </p>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}