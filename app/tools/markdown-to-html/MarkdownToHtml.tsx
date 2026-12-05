"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let index = 0;
  const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
  const inline = (text: string) => {
    let safe = escapeHtml(text);
    safe = safe.replace(/`([^`]+)`/g, "<code>$1</code>");
    safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    safe = safe.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    safe = safe.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    safe = safe.replace(/_([^_]+)_/g, "<em>$1</em>");
    safe = safe.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, href: string) => {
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
    if (index + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[index + 1]) && line.includes("|")) {
      const headings = cells(line);
      const alignment = cells(lines[index + 1]);
      if (headings.length && headings.length === alignment.length && alignment.every((cell) => /^:?-{3,}:?$/.test(cell))) {
        index += 2;
        const rows: string[][] = [];
        while (index < lines.length && lines[index].includes("|") && lines[index].trim()) rows.push(cells(lines[index++]));
        const header = headings.map((cell, cellIndex) => {
          const align = alignment[cellIndex].startsWith(":") && alignment[cellIndex].endsWith(":") ? "center" : alignment[cellIndex].endsWith(":") ? "right" : alignment[cellIndex].startsWith(":") ? "left" : "";
          return `<th${align ? ` style="text-align:${align}"` : ""}>${inline(cell)}</th>`;
        }).join("");
        const body = rows.map((row) => `<tr>${headings.map((_heading, cellIndex) => {
          const cell = row[cellIndex] ?? "";
          const align = alignment[cellIndex].startsWith(":") && alignment[cellIndex].endsWith(":") ? "center" : alignment[cellIndex].endsWith(":") ? "right" : alignment[cellIndex].startsWith(":") ? "left" : "";
          return `<td${align ? ` style="text-align:${align}"` : ""}>${inline(cell)}</td>`;
        }).join("")}</tr>`).join("");
        blocks.push(`<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`);
        continue;
      }
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      blocks.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      index++;
      continue;
    }
    if (index + 1 < lines.length && /^\s*(===+|---+)\s*$/.test(lines[index + 1])) {
      const level = lines[index + 1].trim().startsWith("=") ? 1 : 2;
      blocks.push(`<h${level}>${inline(line.trim())}</h${level}>`);
      index += 2;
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
        const task = /^\[([ xX])\]\s+(.*)$/.exec(item[2]);
        items.push(task
          ? `<li class="task-list-item"><input type="checkbox" disabled aria-label="${task[1].trim() ? "Completed task" : "Task"}"${task[1].trim() ? " checked" : ""}> ${inline(task[2])}</li>`
          : `<li>${inline(item[2])}</li>`);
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

export default function MarkdownToHtml() {
  const [markdown, setMarkdown] = useState("");
  const [standalone, setStandalone] = useState(false);
  const [documentTitle, setDocumentTitle] = useState("Converted Markdown");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const bodyHtml = useMemo(() => markdownToHtml(markdown), [markdown]);
  const html = useMemo(() => standalone
    ? `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${escapeHtml(documentTitle)}</title>\n</head>\n<body>\n${bodyHtml.split("\n").map((line) => `  ${line}`).join("\n")}\n</body>\n</html>`
    : bodyHtml, [bodyHtml, documentTitle, standalone]);

  async function copy() {
    setError("");
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(html);
      setMessage("Copied converted HTML to clipboard.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "converted-markdown.html";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    setMarkdown("");
    setStandalone(false);
    setDocumentTitle("Converted Markdown");
    setMessage("");
    setError("");
  }

  return (
    <ToolShell title="Markdown to HTML" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · MARKUP CONVERTER</span><p>Convert supported Markdown blocks and inline syntax to safe HTML, preview it, and export a page if needed.</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Markdown source</h3>
            <label className="suite-field"><span>Write or paste Markdown</span><textarea className="tool-input suite-code-input" rows={12} value={markdown} onChange={(event) => { setMarkdown(event.target.value); setMessage(""); setError(""); }} placeholder={"# Heading\n\nWrite **bold**, *italic*, `code`, lists, links, or fenced code."} /></label>
            <p className="suite-muted">Supports ATX and setext headings, paragraphs, emphasis, strikethrough, safe links, blockquotes, simple tables, task and standard lists, horizontal rules, inline code, and fenced code blocks.</p>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>HTML output</h3><span className="suite-muted">Raw HTML is escaped for safety</span></div></div>
            <textarea className="tool-input suite-code-input" rows={8} readOnly value={html} placeholder="Converted HTML will appear here." aria-label="Converted HTML source" />
            <label className="suite-check"><input type="checkbox" checked={standalone} onChange={(event) => setStandalone(event.target.checked)} /> Wrap in a standalone HTML document</label>
            {standalone && <label className="suite-field"><span>Document title</span><input className="tool-input" maxLength={120} value={documentTitle} onChange={(event) => setDocumentTitle(event.target.value)} /></label>}
            <div className="suite-html-preview"><strong>Safe preview</strong><div dangerouslySetInnerHTML={{ __html: bodyHtml }} /></div>
            <div className="suite-actions">
              <button type="button" className="tool-secondary-button" disabled={!html} onClick={() => void copy()}>Copy HTML</button>
              <button type="button" className="tool-secondary-button" disabled={!html} onClick={download}>Download .html</button>
            </div>
            <p className="suite-muted">Only HTTP(S) and mailto links are retained. Raw HTML is escaped. Nested lists, images, and extension-specific syntax are not supported.</p>
            {(message || error) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
          </section>
        </div>
      </div>
      <style jsx global>{`
        .suite-html-preview{margin-top:14px;padding:14px;border:1px solid #e6eaf0;border-radius:12px;background:#fff;color:#263248;overflow-wrap:anywhere}
        .suite-html-preview>strong{display:block;margin-bottom:8px;color:var(--text-muted);font-size:10px;text-transform:uppercase;letter-spacing:.08em}
        .suite-html-preview h1,.suite-html-preview h2,.suite-html-preview h3{margin:12px 0 6px}
        .suite-html-preview h1{font-size:1.75rem}
        .suite-html-preview h2{font-size:1.45rem}
        .suite-html-preview h3{font-size:1.2rem}
        .suite-html-preview p{margin:7px 0;line-height:1.55}
        .suite-html-preview pre{overflow:auto;padding:10px;border-radius:8px;background:#f4f6f9}
        .suite-html-preview code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
        .suite-html-preview blockquote{margin:8px 0;padding-left:12px;border-left:3px solid var(--accent)}
        .suite-html-preview table{border-collapse:collapse;width:100%;margin:10px 0}
        .suite-html-preview th,.suite-html-preview td{border:1px solid #e6eaf0;padding:6px 9px}
        .suite-html-preview .task-list-item{list-style:none;margin-left:-1.25rem}
        .suite-html-preview .task-list-item input{margin-right:6px}
      `}</style>
    </ToolShell>
  );
}
