"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Markdown engine                                                     */
/* ------------------------------------------------------------------ */

type Options = {
  breaks: boolean;
  linkify: boolean;
  allowHtml: boolean;
  newTab: boolean;
};

const ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ESCAPE_MAP[character] ?? character);
}

function isSafeUrl(url: string, allowDataImage = false): boolean {
  const cleaned = url
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/[\u0000-\u001f]/g, "")
    .trim();
  if (!cleaned) return false;
  if (/^data:/i.test(cleaned)) {
    return allowDataImage && /^data:image\/(png|jpe?g|gif|webp);/i.test(cleaned);
  }
  if (/^(javascript|vbscript|file|blob):/i.test(cleaned)) return false;
  return true;
}

function sanitizeRawTag(tag: string): string {
  return tag
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /\s(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*'|(?:javascript|vbscript|data):[^\s>]*)/gi,
      "",
    );
}

function renderEmphasis(source: string): string {
  return source
    .replace(/\*\*\*([^*]+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__([\s\S]+?)__/g, "<strong>$1</strong>")
    .replace(/~~([\s\S]+?)~~/g, "<del>$1</del>")
    .replace(/(^|[^\w*])\*([^*\n]+?)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w_])_([^_\n]+?)_(?!\w)/g, "$1<em>$2</em>");
}

function renderInline(text: string, opts: Options): string {
  const store: string[] = [];
  const put = (html: string): string => {
    store.push(html);
    return `\u0000${store.length - 1}\u0000`;
  };

  let src = text;

  if (opts.allowHtml) {
    src = src.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*?)?\/?>/g, (tag) => put(sanitizeRawTag(tag)));
  }

  src = src.replace(/(`+)([\s\S]*?)\1/g, (_m, _ticks: string, code: string) => {
    let inner = code;
    if (inner.length > 2 && inner.startsWith(" ") && inner.endsWith(" ") && inner.trim()) {
      inner = inner.slice(1, -1);
    }
    return put(`<code>${escapeHtml(inner)}</code>`);
  });

  src = src.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, (_m, character: string) => put(escapeHtml(character)));

  src = escapeHtml(src);

  src = src.replace(
    /!\[([^\]]*)\]\(\s*([^)\s]+?)(?:\s+&quot;([^)]*?)&quot;)?\s*\)/g,
    (_m, alt: string, url: string, title: string | undefined) => {
      if (!isSafeUrl(url, true)) return alt;
      return put(`<img src="${url}" alt="${alt}"${title ? ` title="${title}"` : ""} loading="lazy" decoding="async">`);
    },
  );

  src = src.replace(
    /\[([^\]]*)\]\(\s*([^)\s]+?)(?:\s+&quot;([^)]*?)&quot;)?\s*\)/g,
    (_m, label: string, url: string, title: string | undefined) => {
      if (!isSafeUrl(url)) return label;
      const rel = opts.newTab ? ' target="_blank" rel="noopener noreferrer"' : ' rel="noopener noreferrer"';
      return put(`<a href="${url}"${title ? ` title="${title}"` : ""}${rel}>${renderEmphasis(label || url)}</a>`);
    },
  );

  src = src.replace(/&lt;((?:https?:|mailto:)[\s\S]*?)&gt;/g, (match, url: string) => {
    if (!isSafeUrl(url)) return match;
    const rel = opts.newTab ? ' target="_blank" rel="noopener noreferrer"' : "";
    return put(`<a href="${url}"${rel}>${url}</a>`);
  });

  if (opts.linkify) {
    src = src.replace(
      /(^|[\s(])((?:https?:\/\/|www\.)[^\s<\u0000]+)/g,
      (match, lead: string, raw: string) => {
        let url = raw;
        let tail = "";
        const trailing = /[.,;:!?)\]'"]+$/.exec(url);
        if (trailing) {
          tail = trailing[0];
          url = url.slice(0, -tail.length);
        }
        if (!url || url === "www.") return match;
        const href = /^www\./i.test(url) ? `http://${url}` : url;
        if (!isSafeUrl(href)) return match;
        const rel = opts.newTab ? ' target="_blank" rel="noopener noreferrer"' : "";
        return `${lead}${put(`<a href="${href}"${rel}>${url}</a>`)}${tail}`;
      },
    );
  }

  src = src.replace(/(?: {2,}|\\)\n/g, () => put("<br>"));
  if (opts.breaks) src = src.replace(/\n/g, () => put("<br>"));

  src = renderEmphasis(src);

  let output = src;
  for (let guard = 0; guard < 12 && output.indexOf("\u0000") !== -1; guard += 1) {
    output = output.replace(/\u0000(\d+)\u0000/g, (_m, index: string) => store[Number(index)] ?? "");
  }
  return output;
}

function splitRow(line: string): string[] {
  let source = line.trim();
  if (source.startsWith("|")) source = source.slice(1);
  if (source.endsWith("|") && !source.endsWith("\\|")) source = source.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\\" && source[index + 1] === "|") {
      current += "|";
      index += 1;
      continue;
    }
    if (character === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  cells.push(current.trim());
  return cells;
}

function isTableDelimiter(line: string): boolean {
  if (!line || !line.includes("-")) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

function buildTable(head: string[], align: string[], rows: string[][], opts: Options): string {
  const alignmentOf = (spec: string) => {
    const left = spec.startsWith(":");
    const right = spec.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return "";
  };
  const headHtml = head
    .map((cell, index) => {
      const alignment = alignmentOf(align[index] ?? "");
      return `<th${alignment ? ` style="text-align:${alignment}"` : ""}>${renderInline(cell, opts)}</th>`;
    })
    .join("");
  const bodyHtml = rows
    .map(
      (row) =>
        `<tr>${head
          .map((_cell, index) => {
            const alignment = alignmentOf(align[index] ?? "");
            return `<td${alignment ? ` style="text-align:${alignment}"` : ""}>${renderInline(row[index] ?? "", opts)}</td>`;
          })
          .join("")}</tr>`,
    )
    .join("\n");
  return `<table>\n<thead>\n<tr>${headHtml}</tr>\n</thead>\n<tbody>\n${bodyHtml}\n</tbody>\n</table>`;
}

const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)([\s\S]*)$/;
const HR_RULE = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ATX = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const QUOTE = /^ {0,3}>/;
const SETEXT = /^ {0,3}(=+|-+)\s*$/;

function isBlockStart(line: string): boolean {
  return (
    ATX.test(line) ||
    FENCE.test(line) ||
    QUOTE.test(line) ||
    HR_RULE.test(line) ||
    LIST_ITEM.test(line) ||
    /^ {0,3}\|/.test(line)
  );
}

function parseList(lines: string[], start: number, opts: Options): { html: string; next: number } {
  const first = LIST_ITEM.exec(lines[start]);
  if (!first) return { html: "", next: start + 1 };

  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const startNumber = ordered ? parseInt(first[2], 10) || 1 : 1;

  const items: { text: string; task: boolean | null }[] = [];
  let index = start;
  let loose = false;

  while (index < lines.length) {
    const match = LIST_ITEM.exec(lines[index]);
    if (!match) break;
    if (match[1].length !== baseIndent) break;
    if (/\d/.test(match[2]) !== ordered) break;

    const chunk: string[] = [match[4]];
    index += 1;

    while (index < lines.length) {
      const raw = lines[index];

      if (!raw.trim()) {
        let lookahead = index;
        while (lookahead < lines.length && !lines[lookahead].trim()) lookahead += 1;
        if (lookahead >= lines.length) {
          index = lookahead;
          break;
        }
        const nextIndent = /^ */.exec(lines[lookahead])?.[0].length ?? 0;
        const nextIsItem = LIST_ITEM.test(lines[lookahead]);
        if (nextIndent > baseIndent) {
          chunk.push("");
          loose = true;
          index += 1;
          continue;
        }
        if (nextIsItem && nextIndent === baseIndent) {
          loose = true;
          index = lookahead;
          break;
        }
        index = lookahead;
        break;
      }

      const indent = /^ */.exec(raw)?.[0].length ?? 0;
      if (indent <= baseIndent) break;
      chunk.push(raw.slice(Math.min(indent, baseIndent + 4)));
      index += 1;
    }

    let text = chunk.join("\n");
    let task: boolean | null = null;
    const taskMatch = /^\[([ xX])\]\s+([\s\S]*)$/.exec(text);
    if (taskMatch) {
      task = taskMatch[1].toLowerCase() === "x";
      text = taskMatch[2];
    }
    items.push({ text, task });
  }

  const tag = ordered ? "ol" : "ul";
  const startAttribute = ordered && startNumber !== 1 ? ` start="${startNumber}"` : "";
  const body = items
    .map((item) => {
      const inner = renderBlocks(item.text.split("\n"), opts);
      const single = /^<p>([\s\S]*)<\/p>$/.exec(inner);
      const content = !loose && single ? single[1] : inner;
      const checkbox =
        item.task === null
          ? ""
          : `<input type="checkbox" disabled${item.task ? " checked" : ""} aria-label="${item.task ? "Completed task" : "Task"}"> `;
      return `<li${item.task === null ? "" : ' class="task-list-item"'}>${checkbox}${content}</li>`;
    })
    .join("\n");

  return { html: `<${tag}${startAttribute}>\n${body}\n</${tag}>`, next: index };
}

function renderBlocks(lines: string[], opts: Options): string {
  const blocks: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1][0];
      const size = fence[1].length;
      const language = (fence[2].trim().split(/\s+/)[0] ?? "").replace(/[^a-zA-Z0-9#+_.-]/g, "");
      index += 1;
      const buffer: string[] = [];
      while (index < lines.length) {
        const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[index]);
        if (close && close[1][0] === marker && close[1].length >= size) break;
        buffer.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push(
        `<pre><code${language ? ` class="language-${language}"` : ""}>${escapeHtml(buffer.join("\n"))}</code></pre>`,
      );
      continue;
    }

    const atx = ATX.exec(line);
    if (atx) {
      const level = atx[1].length;
      blocks.push(`<h${level}>${renderInline(atx[2] ?? "", opts)}</h${level}>`);
      index += 1;
      continue;
    }

    if (HR_RULE.test(line)) {
      blocks.push("<hr>");
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const buffer: string[] = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        buffer.push(lines[index].replace(/^ {0,3}> ?/, ""));
        index += 1;
      }
      blocks.push(`<blockquote>\n${renderBlocks(buffer, opts)}\n</blockquote>`);
      continue;
    }

    if (line.includes("|") && index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
      const head = splitRow(line);
      const align = splitRow(lines[index + 1]);
      if (head.length === align.length) {
        index += 2;
        const rows: string[][] = [];
        while (index < lines.length && lines[index].trim() && lines[index].includes("|")) {
          rows.push(splitRow(lines[index]));
          index += 1;
        }
        blocks.push(buildTable(head, align, rows, opts));
        continue;
      }
    }

    if (LIST_ITEM.test(line)) {
      const result = parseList(lines, index, opts);
      blocks.push(result.html);
      index = result.next;
      continue;
    }

    const paragraph: string[] = [];
    let setextLevel = 0;

    while (index < lines.length) {
      const current = lines[index];
      if (!current.trim()) break;
      if (paragraph.length && SETEXT.test(current)) {
        setextLevel = current.trim().startsWith("=") ? 1 : 2;
        break;
      }
      if (paragraph.length && isBlockStart(current)) break;
      paragraph.push(current);
      index += 1;
    }

    if (setextLevel) {
      blocks.push(`<h${setextLevel}>${renderInline(paragraph.join(" "), opts)}</h${setextLevel}>`);
      index += 1;
    } else if (paragraph.length) {
      blocks.push(`<p>${renderInline(paragraph.join("\n"), opts)}</p>`);
    } else {
      index += 1;
    }
  }

  return blocks.join("\n");
}

function normalizeIndent(markdown: string): string {
  let fence: string | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (match) {
        if (fence === null) fence = match[1][0];
        else if (match[1][0] === fence) fence = null;
        return line;
      }
      if (fence !== null) return line;
      const lead = /^[ \t]*/.exec(line)?.[0] ?? "";
      if (!lead.includes("\t")) return line;
      return lead.replace(/\t/g, "  ") + line.slice(lead.length);
    })
    .join("\n");
}

function markdownToHtml(markdown: string, opts: Options): string {
  const source = normalizeIndent(markdown.replace(/\u0000/g, "").replace(/\r\n?/g, "\n"));
  return renderBlocks(source.split("\n"), opts);
}

/* ------------------------------------------------------------------ */
/*  Export CSS                                                          */
/* ------------------------------------------------------------------ */

function exportCss(theme: "light" | "dark"): string {
  const dark = theme === "dark";
  const bg = dark ? "#0f172a" : "#ffffff";
  const fg = dark ? "#e2e8f0" : "#1e293b";
  const muted = dark ? "#94a3b8" : "#64748b";
  const line = dark ? "#334155" : "#e2e8f0";
  const soft = dark ? "#1e293b" : "#f8fafc";
  const accent = "#ff5a1f";
  return [
    `:root{color-scheme:${dark ? "dark" : "light"}}`,
    `*{box-sizing:border-box}`,
    `body{margin:0;padding:48px 20px;background:${bg};color:${fg};font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}`,
    `.markdown-body{max-width:820px;margin:0 auto}`,
    `.markdown-body>*:first-child{margin-top:0}`,
    `h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.6em 0 .6em;font-weight:800;letter-spacing:-.02em}`,
    `h1{font-size:2.2rem;border-bottom:2px solid ${accent};padding-bottom:.3em}`,
    `h2{font-size:1.6rem;border-bottom:1px solid ${line};padding-bottom:.25em}`,
    `h3{font-size:1.3rem}`,
    `a{color:${accent};text-decoration:none;border-bottom:1px solid rgba(255,90,31,.35)}`,
    `a:hover{border-bottom-color:${accent}}`,
    `p{margin:.85em 0}`,
    `strong{font-weight:700}`,
    `del{opacity:.65}`,
    `code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;background:${soft};border:1px solid ${line};border-radius:6px;padding:.12em .38em}`,
    `pre{background:${soft};border:1px solid ${line};border-radius:12px;padding:16px 18px;overflow:auto;margin:1.1em 0}`,
    `pre code{background:none;border:0;padding:0;font-size:.88em;line-height:1.6}`,
    `blockquote{margin:1.1em 0;padding:.6em 1.1em;border-left:4px solid ${accent};background:${soft};border-radius:0 10px 10px 0;color:${muted}}`,
    `blockquote p{margin:.3em 0}`,
    `ul,ol{padding-left:1.5em;margin:.85em 0}`,
    `li{margin:.3em 0}`,
    `li>ul,li>ol{margin:.25em 0}`,
    `.task-list-item{list-style:none;margin-left:-1.2em}`,
    `.task-list-item input{margin-right:.55em;accent-color:${accent}}`,
    `table{border-collapse:collapse;width:100%;margin:1.2em 0;font-size:.95em}`,
    `th,td{border:1px solid ${line};padding:.55em .8em;text-align:left}`,
    `th{background:${soft};font-weight:700}`,
    `tbody tr:nth-child(2n){background:${dark ? "rgba(255,255,255,.02)" : "rgba(15,23,42,.02)"}}`,
    `hr{border:0;height:1px;background:${line};margin:2em 0}`,
    `img{max-width:100%;height:auto;border-radius:10px}`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/*  Samples                                                             */
/* ------------------------------------------------------------------ */

const SAMPLE = [
  "# Markdown to HTML Studio",
  "",
  "A **complete** demo covering everything this converter understands.",
  "",
  "## Inline formatting",
  "",
  "Write **bold**, *italic*, ***both***, ~~strikethrough~~ and `inline code`.",
  "Links like [OpenAI](https://openai.com) and bare URLs such as https://example.com are supported.",
  "",
  "> Blockquotes can contain **markdown** too.",
  "",
  "## Lists",
  "",
  "- First item",
  "- Second item",
  "  - Nested item one",
  "  - Nested item two",
  "- Third item",
  "",
  "1. First step",
  "2. Second step",
  "3. Third step",
  "",
  "- [x] Ship the parser",
  "- [ ] Write the docs",
  "- [ ] Add more tests",
  "",
  "## Table",
  "",
  "| Feature | Status | Notes |",
  "| :--- | :---: | ---: |",
  "| Headings | Done | ATX + Setext |",
  "| Tables | Done | GFM alignment |",
  "| Lists | Done | Nested + tasks |",
  "",
  "## Code",
  "",
  "```ts",
  "export function greet(name: string): string {",
  "  return `Hello, ${name}!`;",
  "}",
  "```",
  "",
  "---",
  "",
  "Everything is converted **locally** in your browser.",
].join("\n");

/* ------------------------------------------------------------------ */
/*  Component                                                           */
/* ------------------------------------------------------------------ */

export default function MarkdownToHtml() {
  const [markdown, setMarkdown] = useState("");
  const [standalone, setStandalone] = useState(false);
  const [includeStyles, setIncludeStyles] = useState(true);
  const [documentTitle, setDocumentTitle] = useState("Converted Markdown");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [breaks, setBreaks] = useState(false);
  const [linkify, setLinkify] = useState(true);
  const [allowHtml, setAllowHtml] = useState(false);
  const [newTab, setNewTab] = useState(true);
  const [tab, setTab] = useState<"preview" | "html">("preview");
  const [showOptions, setShowOptions] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  const options = useMemo<Options>(
    () => ({ breaks, linkify, allowHtml, newTab }),
    [breaks, linkify, allowHtml, newTab],
  );

  const bodyHtml = useMemo(() => markdownToHtml(markdown, options), [markdown, options]);

  const html = useMemo(() => {
    if (!standalone) return bodyHtml;
    const styles = includeStyles ? `\n  <style>\n${exportCss(theme)}\n  </style>` : "";
    const indented = bodyHtml
      .split("\n")
      .map((line) => (line ? `    ${line}` : line))
      .join("\n");
    return [
      "<!doctype html>",
      `<html lang="en" data-theme="${theme}">`,
      "<head>",
      '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1">',
      `  <title>${escapeHtml(documentTitle || "Converted Markdown")}</title>${styles}`,
      "</head>",
      "<body>",
      '  <main class="markdown-body">',
      indented,
      "  </main>",
      "</body>",
      "</html>",
    ].join("\n");
  }, [bodyHtml, documentTitle, includeStyles, standalone, theme]);

  const stats = useMemo(() => {
    const trimmed = markdown.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const lines = markdown ? markdown.split("\n").length : 0;
    return {
      words,
      chars: markdown.length,
      lines,
      read: Math.max(1, Math.round(words / 200)),
    };
  }, [markdown]);

  const fileName = useMemo(() => {
    const slug = (documentTitle || "converted-markdown")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return `${slug || "converted-markdown"}.html`;
  }, [documentTitle]);

  const copyText = useCallback(
    async (value: string, message: string) => {
      if (!value) {
        notify("err", "There is nothing to copy yet.");
        return;
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        } else {
          const helper = document.createElement("textarea");
          helper.value = value;
          helper.style.position = "fixed";
          helper.style.opacity = "0";
          document.body.appendChild(helper);
          helper.select();
          const ok = document.execCommand("copy");
          document.body.removeChild(helper);
          if (!ok) throw new Error("Copy was blocked by the browser.");
        }
        notify("ok", message);
      } catch (caught) {
        notify("err", caught instanceof Error ? caught.message : "Could not copy to the clipboard.");
      }
    },
    [notify],
  );

  const download = useCallback(
    (content: string, filename: string, mime: string) => {
      if (!content) {
        notify("err", "There is nothing to download yet.");
        return;
      }
      const url = URL.createObjectURL(new Blob([content], { type: mime }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify("ok", `Downloaded ${filename}.`);
    },
    [notify],
  );

  const applyEdit = useCallback(
    (updater: (value: string, start: number, end: number) => { value: string; selStart: number; selEnd: number }) => {
      const element = editorRef.current;
      if (!element) return;
      const start = element.selectionStart;
      const end = element.selectionEnd;
      const result = updater(markdown, start, end);
      setMarkdown(result.value);
      requestAnimationFrame(() => {
        element.focus();
        element.setSelectionRange(result.selStart, result.selEnd);
      });
    },
    [markdown],
  );

  const wrap = useCallback(
    (before: string, after: string, placeholder: string) => {
      applyEdit((value, start, end) => {
        const selected = value.slice(start, end) || placeholder;
        const next = value.slice(0, start) + before + selected + after + value.slice(end);
        return {
          value: next,
          selStart: start + before.length,
          selEnd: start + before.length + selected.length,
        };
      });
    },
    [applyEdit],
  );

  const prefixLines = useCallback(
    (make: (index: number) => string) => {
      applyEdit((value, start, end) => {
        const lineStart = value.lastIndexOf("\n", start - 1) + 1;
        let lineEnd = value.indexOf("\n", end);
        if (lineEnd === -1) lineEnd = value.length;
        const block = value.slice(lineStart, lineEnd);
        const next = block
          .split("\n")
          .map((line, index) => (line.trim() ? `${make(index)}${line}` : line))
          .join("\n");
        return {
          value: value.slice(0, lineStart) + next + value.slice(lineEnd),
          selStart: lineStart,
          selEnd: lineStart + next.length,
        };
      });
    },
    [applyEdit],
  );

  const insert = useCallback(
    (snippet: string) => {
      applyEdit((value, start, end) => {
        const lead = start > 0 && !value.slice(0, start).endsWith("\n") ? "\n" : "";
        const next = value.slice(0, start) + lead + snippet + value.slice(end);
        const caret = start + lead.length + snippet.length;
        return { value: next, selStart: caret, selEnd: caret };
      });
    },
    [applyEdit],
  );

  const readFile = useCallback(
    (file: File) => {
      if (file.size > 2 * 1024 * 1024) {
        notify("err", "That file is larger than 2 MB.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        setMarkdown(String(reader.result ?? ""));
        notify("ok", `Loaded ${file.name}.`);
      };
      reader.onerror = () => notify("err", "Could not read that file.");
      reader.readAsText(file);
    },
    [notify],
  );

  const reset = useCallback(() => {
    setMarkdown("");
    setStandalone(false);
    setIncludeStyles(true);
    setDocumentTitle("Converted Markdown");
    setTheme("light");
    setBreaks(false);
    setLinkify(true);
    setAllowHtml(false);
    setNewTab(true);
    setTab("preview");
    setToast(null);
  }, []);

  const onEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      insert("  ");
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    const key = event.key.toLowerCase();
    if (key === "b") {
      event.preventDefault();
      wrap("**", "**", "bold text");
    } else if (key === "i") {
      event.preventDefault();
      wrap("*", "*", "italic text");
    } else if (key === "k") {
      event.preventDefault();
      wrap("[", "](https://example.com)", "link text");
    } else if (key === "s") {
      event.preventDefault();
      download(html, fileName, "text/html;charset=utf-8");
    }
  };

  return (
    <ToolShell title="Markdown to HTML Studio" onReset={reset} wide>
      <div className="mds">
        {/* Sleek Dark Hero */}
        <div className="mds-hero">
          <div className="mds-hero-text">
            <span className="mds-eyebrow">TEXT STUDIO · MARKUP ENGINE</span>
            <h2>Markdown to HTML Studio</h2>
            <p>
              Write, preview and export production-ready HTML. Everything runs locally in your
              browser — no accounts, no uploads.
            </p>
          </div>
          <div className="mds-hero-badges">
            <span className="mds-badge">100% local</span>
            <span className="mds-badge">Zero upload</span>
            <span className="mds-badge">XSS-safe</span>
          </div>
        </div>

        <div className="mds-bar">
          <div className="mds-bar-group">
            <button type="button" className="mds-btn" onClick={() => setMarkdown(SAMPLE)}>
              Load sample
            </button>
            <button type="button" className="mds-btn" onClick={() => fileRef.current?.click()}>
              Import .md
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".md,.markdown,.mdown,.mkd,.txt,text/markdown,text/plain"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) readFile(file);
                event.target.value = "";
              }}
            />
            <button type="button" className="mds-btn" onClick={reset} disabled={!markdown}>
              Clear
            </button>
          </div>
          <div className="mds-bar-group">
            <button
              type="button"
              className={`mds-btn${showOptions ? " is-active" : ""}`}
              aria-expanded={showOptions}
              onClick={() => setShowOptions((value) => !value)}
            >
              Options
            </button>
            <button
              type="button"
              className={`mds-btn${showHelp ? " is-active" : ""}`}
              aria-expanded={showHelp}
              onClick={() => setShowHelp((value) => !value)}
            >
              Cheatsheet
            </button>
          </div>
        </div>

        {showOptions && (
          <div className="mds-options">
            <label className="mds-switch">
              <input type="checkbox" checked={standalone} onChange={(event) => setStandalone(event.target.checked)} />
              <span>Wrap in a complete HTML document</span>
            </label>
            <label className="mds-switch">
              <input
                type="checkbox"
                checked={includeStyles}
                disabled={!standalone}
                onChange={(event) => setIncludeStyles(event.target.checked)}
              />
              <span>Embed readable CSS in the export</span>
            </label>
            <label className="mds-switch">
              <input type="checkbox" checked={breaks} onChange={(event) => setBreaks(event.target.checked)} />
              <span>Treat single newlines as line breaks</span>
            </label>
            <label className="mds-switch">
              <input type="checkbox" checked={linkify} onChange={(event) => setLinkify(event.target.checked)} />
              <span>Auto-link bare URLs</span>
            </label>
            <label className="mds-switch">
              <input type="checkbox" checked={newTab} onChange={(event) => setNewTab(event.target.checked)} />
              <span>Open links in a new tab</span>
            </label>
            <label className="mds-switch">
              <input type="checkbox" checked={allowHtml} onChange={(event) => setAllowHtml(event.target.checked)} />
              <span>Allow raw HTML passthrough (sanitised)</span>
            </label>
            <label className="mds-field">
              <span>Document title</span>
              <input
                type="text"
                maxLength={120}
                value={documentTitle}
                disabled={!standalone}
                onChange={(event) => setDocumentTitle(event.target.value)}
              />
            </label>
            <div className="mds-field">
              <span>Theme (preview &amp; export)</span>
              <div className="mds-segmented">
                <button
                  type="button"
                  className={theme === "light" ? "is-active" : ""}
                  onClick={() => setTheme("light")}
                >
                  Light
                </button>
                <button
                  type="button"
                  className={theme === "dark" ? "is-active" : ""}
                  onClick={() => setTheme("dark")}
                >
                  Dark
                </button>
              </div>
            </div>
          </div>
        )}

        {showHelp && (
          <div className="mds-help">
            {[
              ["# Heading", "H1 – H6"],
              ["**bold** / *italic*", "Emphasis"],
              ["~~strike~~", "Strikethrough"],
              ["`code`", "Inline code"],
              ["```lang … ```", "Fenced code block"],
              ["> quote", "Blockquote"],
              ["- item / 1. item", "Lists (nest with 2 spaces)"],
              ["- [x] task", "Task list"],
              ["| a | b |", "Table with alignment row"],
              ["[text](https://url)", "Link"],
              ["![alt](https://img)", "Image"],
              ["---", "Horizontal rule"],
              ["Ctrl / ⌘ + B, I, K, S", "Shortcuts"],
            ].map(([syntax, meaning]) => (
              <div className="mds-help-row" key={syntax}>
                <code>{syntax}</code>
                <span>{meaning}</span>
              </div>
            ))}
          </div>
        )}

        {/* Main Split Grid - Now stretches full height */}
        <div className="mds-grid">
          {/* Editor Pane */}
          <section
            className={`mds-pane${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file) readFile(file);
            }}
          >
            <header className="mds-pane-head">
              <div>
                <h3>Markdown source</h3>
                <span className="mds-sub">
                  {stats.words} words · {stats.chars} chars · {stats.lines} lines · ~{stats.read} min read
                </span>
              </div>
              <div className="mds-pane-actions">
                <button
                  type="button"
                  className="mds-btn"
                  disabled={!markdown}
                  onClick={() => void copyText(markdown, "Markdown copied to clipboard.")}
                >
                  Copy MD
                </button>
                <button
                  type="button"
                  className="mds-btn"
                  disabled={!markdown}
                  onClick={() => download(markdown, "document.md", "text/markdown;charset=utf-8")}
                >
                  .md
                </button>
              </div>
            </header>

            <div className="mds-toolbar" role="toolbar" aria-label="Markdown formatting">
              <button type="button" className="mds-tool" title="Bold (Ctrl+B)" onClick={() => wrap("**", "**", "bold text")}>
                <b>B</b>
              </button>
              <button type="button" className="mds-tool" title="Italic (Ctrl+I)" onClick={() => wrap("*", "*", "italic text")}>
                <i>I</i>
              </button>
              <button type="button" className="mds-tool" title="Strikethrough" onClick={() => wrap("~~", "~~", "struck text")}>
                <s>S</s>
              </button>
              <button type="button" className="mds-tool" title="Inline code" onClick={() => wrap("`", "`", "code")}>
                {"</>"}
              </button>
              <span className="mds-sep" />
              <button type="button" className="mds-tool" title="Heading 1" onClick={() => prefixLines(() => "# ")}>
                H1
              </button>
              <button type="button" className="mds-tool" title="Heading 2" onClick={() => prefixLines(() => "## ")}>
                H2
              </button>
              <button type="button" className="mds-tool" title="Heading 3" onClick={() => prefixLines(() => "### ")}>
                H3
              </button>
              <span className="mds-sep" />
              <button type="button" className="mds-tool" title="Bulleted list" onClick={() => prefixLines(() => "- ")}>
                • List
              </button>
              <button type="button" className="mds-tool" title="Numbered list" onClick={() => prefixLines((i) => `${i + 1}. `)}>
                1. List
              </button>
              <button type="button" className="mds-tool" title="Task list" onClick={() => prefixLines(() => "- [ ] ")}>
                ☑ Task
              </button>
              <button type="button" className="mds-tool" title="Blockquote" onClick={() => prefixLines(() => "> ")}>
                ❝
              </button>
              <span className="mds-sep" />
              <button
                type="button"
                className="mds-tool"
                title="Link (Ctrl+K)"
                onClick={() => wrap("[", "](https://example.com)", "link text")}
              >
                Link
              </button>
              <button
                type="button"
                className="mds-tool"
                title="Image"
                onClick={() => wrap("![", "](https://example.com/image.png)", "alt text")}
              >
                Image
              </button>
              <button
                type="button"
                className="mds-tool"
                title="Table"
                onClick={() => insert("| Column A | Column B |\n| --- | :---: |\n| Value | Value |\n")}
              >
                Table
              </button>
              <button type="button" className="mds-tool" title="Code block" onClick={() => insert("```ts\n// code\n```\n")}>
                {"{ }"}
              </button>
              <button type="button" className="mds-tool" title="Divider" onClick={() => insert("\n---\n")}>
                ―
              </button>
            </div>

            <textarea
              ref={editorRef}
              className="mds-input mds-editor"
              value={markdown}
              spellCheck={false}
              onChange={(event) => setMarkdown(event.target.value)}
              onKeyDown={onEditorKeyDown}
              placeholder={"# Start writing Markdown\n\nDrop a .md file here, or use the toolbar above."}
              aria-label="Markdown source"
            />

            <p className="mds-hint">Drag &amp; drop a .md file anywhere in this panel · Tab inserts two spaces</p>
          </section>

          {/* Preview Pane */}
          <section className="mds-pane">
            <header className="mds-pane-head">
              <div className="mds-tabs" role="tablist" aria-label="Output view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "preview"}
                  className={tab === "preview" ? "is-active" : ""}
                  onClick={() => setTab("preview")}
                >
                  Preview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "html"}
                  className={tab === "html" ? "is-active" : ""}
                  onClick={() => setTab("html")}
                >
                  HTML
                </button>
              </div>
              <div className="mds-pane-actions">
                <button
                  type="button"
                  className="mds-btn"
                  disabled={!html}
                  onClick={() =>
                    void copyText(tab === "html" ? html : bodyHtml, tab === "html" ? "HTML document copied." : "HTML copied.")
                  }
                >
                  Copy
                </button>
                <button
                  type="button"
                  className="mds-btn primary"
                  disabled={!html}
                  onClick={() => download(html, fileName, "text/html;charset=utf-8")}
                >
                  Download .html
                </button>
              </div>
            </header>

            {tab === "preview" ? (
              bodyHtml ? (
                <div
                  className={`mds-preview${theme === "dark" ? " is-dark" : ""}`}
                  dangerouslySetInnerHTML={{ __html: bodyHtml }}
                />
              ) : (
                <div className="mds-empty">
                  <strong>Nothing to preview yet</strong>
                  <span>Start typing Markdown, load the sample, or drop a file.</span>
                </div>
              )
            ) : (
              <textarea
                className="mds-input mds-code"
                readOnly
                spellCheck={false}
                value={html}
                placeholder="Converted HTML will appear here."
                aria-label="Converted HTML source"
              />
            )}

            <p className="mds-hint">
              Raw HTML is escaped unless you enable passthrough · Nested blockquotes, task lists,
              GFM tables, setext headings and autolinks are all supported.
            </p>
          </section>
        </div>

        {toast && (
          <div className={`mds-toast${toast.kind === "err" ? " is-error" : ""}`} role={toast.kind === "err" ? "alert" : "status"}>
            {toast.text}
          </div>
        )}
      </div>

      <style jsx global>{`
        .mds {
          --mds-a: #ff5a1f;
          --mds-a2: #e64a14;
          --mds-grad: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          --mds-ink: #0f172a;
          --mds-muted: #64748b;
          --mds-line: #e2e8f0;
          --mds-soft: #f8fafc;
          --mds-radius: 16px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          color: var(--mds-ink);
          font-size: 14px;
          height: 100%;
        }
        .mds *,
        .mds *::before,
        .mds *::after {
          box-sizing: border-box;
        }

        /* Sleek Dark Hero */
        .mds-hero {
          position: relative;
          display: flex;
          flex-wrap: wrap;
          gap: 18px;
          align-items: center;
          justify-content: space-between;
          padding: 24px 28px;
          border-radius: 20px;
          color: #fff;
          background: #0f172a;
          border: 1px solid #1e293b;
          box-shadow: 0 20px 40px -20px rgba(15, 23, 42, 0.6);
          overflow: hidden;
        }
        .mds-hero::before {
          content: "";
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at 10% 0%, rgba(255, 90, 31, 0.15) 0%, transparent 50%);
          pointer-events: none;
        }
        .mds-hero-text { max-width: 620px; position: relative; z-index: 1; }
        .mds-eyebrow {
          display: inline-block;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          padding: 5px 10px;
          border-radius: 999px;
          background: rgba(255, 90, 31, 0.15);
          color: #ff9a76;
          border: 1px solid rgba(255, 90, 31, 0.3);
        }
        .mds-hero h2 {
          margin: 12px 0 6px;
          font-size: 1.65rem;
          line-height: 1.2;
          font-weight: 800;
          letter-spacing: -0.02em;
          color: #fff;
        }
        .mds-hero p {
          margin: 0;
          font-size: 13.5px;
          line-height: 1.6;
          color: #94a3b8;
        }
        .mds-hero-badges { display: flex; flex-wrap: wrap; gap: 8px; position: relative; z-index: 1; }
        .mds-badge {
          font-size: 11px;
          font-weight: 700;
          padding: 7px 12px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.1);
          white-space: nowrap;
          color: #e2e8f0;
        }

        /* Action Bar */
        .mds-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          justify-content: space-between;
          align-items: center;
        }
        .mds-bar-group { display: flex; flex-wrap: wrap; gap: 8px; }

        .mds-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          height: 36px;
          padding: 0 16px;
          border-radius: 10px;
          border: 1px solid var(--mds-line);
          background: #fff;
          color: #334155;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .mds-btn:hover:not(:disabled) {
          border-color: rgba(255, 90, 31, 0.4);
          background: #fff6f2;
          color: var(--mds-a2);
          transform: translateY(-1px);
        }
        .mds-btn:active:not(:disabled) { transform: translateY(0); }
        .mds-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .mds-btn.is-active {
          border-color: var(--mds-a);
          background: #fff2ec;
          color: var(--mds-a2);
        }
        .mds-btn.primary {
          border-color: transparent;
          background: var(--mds-grad);
          color: #fff;
          box-shadow: 0 8px 20px -8px rgba(230, 74, 20, 0.8);
        }
        .mds-btn.primary:hover:not(:disabled) { color: #fff; filter: brightness(1.08); }

        /* Options + Help */
        .mds-options,
        .mds-help {
          display: grid;
          gap: 14px;
          padding: 18px 20px;
          border: 1px solid var(--mds-line);
          border-radius: var(--mds-radius);
          background: #fff;
          box-shadow: 0 10px 30px -20px rgba(15, 23, 42, 0.3);
        }
        .mds-options { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
        .mds-help { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }

        .mds-switch {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          font-size: 13px;
          font-weight: 600;
          color: #3a4a63;
          cursor: pointer;
          line-height: 1.45;
        }
        .mds-switch input {
          margin: 2px 0 0;
          width: 16px;
          height: 16px;
          accent-color: var(--mds-a);
          cursor: pointer;
          flex-shrink: 0;
        }
        .mds-switch input:disabled { cursor: not-allowed; opacity: 0.5; }

        .mds-field { display: flex; flex-direction: column; gap: 6px; }
        .mds-field > span {
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--mds-muted);
        }
        .mds-field > input {
          height: 38px;
          padding: 0 12px;
          border-radius: 10px;
          border: 1px solid var(--mds-line);
          background: var(--mds-soft);
          font-size: 13px;
          color: var(--mds-ink);
          outline: none;
          transition: all 0.15s ease;
        }
        .mds-field > input:focus {
          border-color: var(--mds-a);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.14);
          background: #fff;
        }
        .mds-field > input:disabled { opacity: 0.55; cursor: not-allowed; }

        .mds-segmented {
          display: inline-flex;
          padding: 4px;
          gap: 4px;
          border-radius: 10px;
          background: var(--mds-soft);
          border: 1px solid var(--mds-line);
        }
        .mds-segmented button {
          height: 30px;
          padding: 0 16px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          font-size: 12.5px;
          font-weight: 700;
          color: var(--mds-muted);
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .mds-segmented button.is-active {
          background: var(--mds-grad);
          color: #fff;
          box-shadow: 0 4px 10px -4px rgba(230, 74, 20, 0.6);
        }

        .mds-help-row {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px 12px;
          border-radius: 10px;
          background: var(--mds-soft);
        }
        .mds-help-row code {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11.5px;
          font-weight: 700;
          color: var(--mds-a2);
        }
        .mds-help-row span { font-size: 11.5px; color: var(--mds-muted); }

        /* Main Grid - Flexes to fill height */
        .mds-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 16px;
          align-items: stretch;
          flex: 1;
          min-height: 600px;
        }
        @media (max-width: 980px) {
          .mds-grid { grid-template-columns: minmax(0, 1fr); }
        }

        .mds-pane {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 16px;
          border: 1px solid var(--mds-line);
          border-radius: var(--mds-radius);
          background: #fff;
          box-shadow: 0 16px 40px -30px rgba(15, 23, 42, 0.5);
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
          height: 100%;
        }
        .mds-pane.is-dragging {
          border-color: var(--mds-a);
          box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.14);
        }

        .mds-pane-head {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: center;
          justify-content: space-between;
          flex-shrink: 0;
        }
        .mds-pane-head h3 {
          margin: 0;
          font-size: 14px;
          font-weight: 800;
          letter-spacing: -0.01em;
        }
        .mds-sub {
          display: block;
          margin-top: 4px;
          font-size: 11.5px;
          color: var(--mds-muted);
        }
        .mds-pane-actions { display: flex; gap: 8px; }

        .mds-tabs {
          display: inline-flex;
          padding: 4px;
          gap: 4px;
          border-radius: 10px;
          background: var(--mds-soft);
          border: 1px solid var(--mds-line);
        }
        .mds-tabs button {
          height: 30px;
          padding: 0 16px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          font-size: 12.5px;
          font-weight: 700;
          color: var(--mds-muted);
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .mds-tabs button.is-active {
          background: var(--mds-grad);
          color: #fff;
          box-shadow: 0 4px 10px -4px rgba(230, 74, 20, 0.6);
        }

        /* Toolbar */
        .mds-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          padding: 6px;
          border-radius: 12px;
          background: var(--mds-soft);
          border: 1px solid var(--mds-line);
          flex-shrink: 0;
        }
        .mds-tool {
          height: 32px;
          min-width: 34px;
          padding: 0 10px;
          border: 1px solid transparent;
          border-radius: 8px;
          background: transparent;
          color: #475569;
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.14s ease;
        }
        .mds-tool:hover {
          background: #fff;
          color: var(--mds-a2);
          border-color: rgba(255, 90, 31, 0.3);
          box-shadow: 0 2px 6px rgba(0,0,0,0.05);
        }
        .mds-sep {
          width: 1px;
          align-self: stretch;
          margin: 4px 4px;
          background: var(--mds-line);
        }

        /* Inputs - Expanded to fill available space */
        .mds-input {
          width: 100%;
          border: 1px solid var(--mds-line);
          border-radius: 12px;
          background: #fbfcfe;
          padding: 16px;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
          font-size: 13.5px;
          line-height: 1.7;
          color: #1e293b;
          outline: none;
          resize: none;
          transition: all 0.15s ease;
          flex: 1; /* Stretches to fill pane */
        }
        .mds-input:focus {
          border-color: var(--mds-a);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
          background: #fff;
        }
        .mds-code {
          background: #0f172a;
          color: #e2e8f0;
          border-color: #1e293b;
        }
        .mds-code:focus { box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.2); background: #0f172a; }

        .mds-hint { margin: 0; font-size: 11.5px; color: var(--mds-muted); line-height: 1.55; flex-shrink: 0; }

        /* Preview - Expanded to fill available space */
        .mds-preview {
          flex: 1;
          overflow-y: auto;
          padding: 24px;
          border: 1px solid var(--mds-line);
          border-radius: 12px;
          background: #fff;
          overflow-wrap: anywhere;
          line-height: 1.7;
          font-size: 14.5px;
          color: #1e293b;
        }
        .mds-preview > *:first-child { margin-top: 0; }
        .mds-preview h1, .mds-preview h2, .mds-preview h3, .mds-preview h4 {
          margin: 1.4em 0 0.5em;
          line-height: 1.28;
          font-weight: 800;
          letter-spacing: -0.01em;
        }
        .mds-preview h1 { font-size: 1.8rem; border-bottom: 2px solid var(--mds-a); padding-bottom: 0.3em; }
        .mds-preview h2 { font-size: 1.45rem; border-bottom: 1px solid var(--mds-line); padding-bottom: 0.25em; }
        .mds-preview h3 { font-size: 1.2rem; }
        .mds-preview p { margin: 0.8em 0; }
        .mds-preview a { color: var(--mds-a2); text-decoration: none; border-bottom: 1px solid rgba(255, 90, 31, 0.35); }
        .mds-preview a:hover { border-bottom-color: var(--mds-a); }
        .mds-preview code {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 0.88em;
          background: var(--mds-soft);
          border: 1px solid var(--mds-line);
          border-radius: 6px;
          padding: 0.15em 0.4em;
          color: #0f172a;
        }
        .mds-preview pre {
          overflow: auto;
          padding: 16px;
          border-radius: 12px;
          background: var(--mds-soft);
          border: 1px solid var(--mds-line);
          margin: 1.2em 0;
        }
        .mds-preview pre code { background: none; border: 0; padding: 0; }
        .mds-preview blockquote {
          margin: 1.2em 0;
          padding: 0.6em 1.1em;
          border-left: 4px solid var(--mds-a);
          background: var(--mds-soft);
          border-radius: 0 10px 10px 0;
          color: #475569;
        }
        .mds-preview blockquote p { margin: 0.25em 0; }
        .mds-preview ul, .mds-preview ol { padding-left: 1.5em; margin: 0.8em 0; }
        .mds-preview li { margin: 0.25em 0; }
        .mds-preview .task-list-item { list-style: none; margin-left: -1.4em; }
        .mds-preview .task-list-item input { margin-right: 0.6em; accent-color: var(--mds-a); }
        .mds-preview table { border-collapse: collapse; width: 100%; margin: 1.2em 0; font-size: 0.95em; }
        .mds-preview th, .mds-preview td { border: 1px solid var(--mds-line); padding: 0.6em 0.8em; }
        .mds-preview th { background: var(--mds-soft); font-weight: 700; }
        .mds-preview hr { border: 0; height: 1px; background: var(--mds-line); margin: 2em 0; }
        .mds-preview img { max-width: 100%; height: auto; border-radius: 10px; }

        .mds-preview.is-dark {
          background: #0f172a;
          border-color: #1e293b;
          color: #e2e8f0;
        }
        .mds-preview.is-dark h1, .mds-preview.is-dark h2, .mds-preview.is-dark h3, .mds-preview.is-dark h4 { color: #fff; }
        .mds-preview.is-dark h1 { border-bottom-color: var(--mds-a); }
        .mds-preview.is-dark h2 { border-bottom-color: #334155; }
        .mds-preview.is-dark code { background: #1e293b; border-color: #334155; color: #ff9a76; }
        .mds-preview.is-dark pre { background: #1e293b; border-color: #334155; }
        .mds-preview.is-dark blockquote { background: #1e293b; color: #94a3b8; }
        .mds-preview.is-dark th { background: #1e293b; }
        .mds-preview.is-dark th, .mds-preview.is-dark td { border-color: #334155; }
        .mds-preview.is-dark hr { background: #334155; }

        .mds-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          flex: 1;
          padding: 24px;
          border: 1px dashed var(--mds-line);
          border-radius: 12px;
          background: var(--mds-soft);
          text-align: center;
          color: var(--mds-muted);
        }
        .mds-empty strong { color: #334155; font-size: 14px; }
        .mds-empty span { font-size: 12.5px; }

        /* Toast */
        .mds-toast {
          position: fixed;
          left: 50%;
          bottom: 26px;
          transform: translateX(-50%);
          z-index: 90;
          max-width: min(92vw, 460px);
          padding: 12px 18px;
          border-radius: 12px;
          background: #0f172a;
          color: #fff;
          font-size: 13px;
          font-weight: 600;
          box-shadow: 0 20px 40px -18px rgba(15, 23, 42, 0.8);
          animation: mds-toast-in 0.22s ease;
        }
        .mds-toast.is-error { background: #b3271b; }
        @keyframes mds-toast-in {
          from { opacity: 0; transform: translate(-50%, 10px); }
          to { opacity: 1; transform: translate(-50%, 0); }
        }

        @media (max-width: 640px) {
          .mds-hero { padding: 20px; }
          .mds-hero h2 { font-size: 1.4rem; }
          .mds-grid { min-height: 800px; }
        }
      `}</style>
    </ToolShell>
  );
}