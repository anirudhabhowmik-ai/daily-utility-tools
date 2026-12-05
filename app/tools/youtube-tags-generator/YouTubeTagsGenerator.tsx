"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

const modifiers = ["how to", "tutorial", "tips", "guide", "explained", "for beginners", "ideas", "review"];
const splitKeywords = (text: string) => text.split(/[,\n;]/).map((value) => value.trim()).filter(Boolean);
const normalize = (value: string) => value.trim().replace(/\s+/g, " ");
const uniqueTags = (tags: string[]) => {
  const seen = new Set<string>();
  return tags.map(normalize).filter((tag) => {
    const key = tag.toLocaleLowerCase();
    if (!tag || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export default function YouTubeTagsGenerator() {
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [keywordText, setKeywordText] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const totalCharacters = useMemo(() => tags.join(", ").length, [tags]);
  const reset = () => { setTitle(""); setTopic(""); setKeywordText(""); setTags([]); setCustomTag(""); setError(""); setStatus(""); };
  const generate = () => {
    setError(""); setStatus(""); setTags([]);
    const mainTopic = normalize(topic);
    if (!mainTopic) { setError("Enter a main video topic before generating tags."); return; }
    const titlePhrase = normalize(title);
    const seeds = uniqueTags([mainTopic, titlePhrase, ...splitKeywords(keywordText)]);
    const suggestions = [...seeds];
    for (const seed of seeds.slice(0, 8)) for (const modifier of modifiers) suggestions.push(`${modifier} ${seed}`);
    for (const word of mainTopic.split(/\s+/).filter((part) => part.length > 2).slice(0, 5)) suggestions.push(word);
    const accepted: string[] = [];
    for (const tag of uniqueTags(suggestions)) {
      if (accepted.join(", ").length + (accepted.length ? 2 : 0) + tag.length > 500) continue;
      accepted.push(tag);
    }
    setTags(accepted);
    setStatus(accepted.length ? `${accepted.length} draft tags generated. Review and tailor them to your video.` : "No usable tags were generated.");
  };
  const removeTag = (tag: string) => { setTags((current) => current.filter((value) => value !== tag)); setStatus(""); };
  const addTag = () => {
    const candidate = normalize(customTag);
    setError(""); setStatus("");
    if (!candidate) { setError("Type a tag to add."); return; }
    if (tags.some((tag) => tag.toLocaleLowerCase() === candidate.toLocaleLowerCase())) { setError("That tag is already in the list."); return; }
    if (totalCharacters + (tags.length ? 2 : 0) + candidate.length > 500) { setError("Adding this tag would exceed the 500-character working limit."); return; }
    setTags((current) => [...current, candidate]); setCustomTag("");
  };
  const copy = async () => {
    if (!tags.length) { setError("Generate or add at least one tag first."); return; }
    try { await navigator.clipboard.writeText(tags.join(", ")); setStatus("Comma-separated tags copied."); setError(""); }
    catch { setError("Copy is unavailable in this browser."); }
  };
  const download = () => {
    if (!tags.length) { setError("Generate or add at least one tag first."); return; }
    const url = URL.createObjectURL(new Blob([tags.join(", ")], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "youtube-tags.txt"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000); setStatus("Tag list downloaded.");
  };
  return <ToolShell title="YouTube Tags Generator" onReset={reset} wide><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">YOUTUBE TAGS · VIDEO METADATA DRAFT</span><p>Build a starting list from your video topic, title, and keywords, then edit it to accurately describe your content.</p></div><span className="suite-local-badge">Runs locally · no ranking promises</span></div>
    <div className="suite-grid">
      <section className="suite-card"><h3>Describe your video</h3>
        <label className="suite-field"><span>Main topic <b>(required)</b></span><input className="tool-input" value={topic} onChange={(e) => { setTopic(e.target.value); setError(""); }} placeholder="e.g. beginner watercolor painting" /></label>
        <label className="suite-field"><span>Video title <b>(optional)</b></span><input className="tool-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Enter your working title" /></label>
        <label className="suite-field"><span>Related keywords <b>(optional)</b></span><textarea className="tool-input" rows={5} value={keywordText} onChange={(e) => setKeywordText(e.target.value)} placeholder={"beginner painting, watercolor supplies\nwatercolor techniques"} aria-describedby="youtube-keyword-help" /></label>
        <p id="youtube-keyword-help" className="suite-muted">Separate keywords with commas, semicolons, or line breaks. Suggestions combine these phrases with common descriptive modifiers.</p>
        <button className="btn" type="button" onClick={generate}>Generate draft tags</button>
        {error && <p className="suite-message is-error" role="alert">{error}</p>}
      </section>
      <section className="suite-card"><div className="suite-output-heading"><div><h3>Tag list</h3><span className={`suite-muted${totalCharacters > 500 ? " suite-message is-error" : ""}`}>{tags.length} tags · {totalCharacters}/500 characters</span></div></div>
        {tags.length ? <div aria-label="Generated tags" style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "16px 0" }}>{tags.map((tag) => <span key={tag} style={{ display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid #d5dce7", borderRadius: 999, padding: "6px 10px", background: "#f7f9fc" }}>{tag}<button type="button" aria-label={`Remove ${tag}`} onClick={() => removeTag(tag)} style={{ border: 0, background: "transparent", cursor: "pointer", fontSize: 18, lineHeight: 1 }}>×</button></span>)}</div> : <p className="suite-muted">Your generated tags will appear here. Review every suggestion for relevance before use.</p>}
        <div className="suite-two-fields"><label className="suite-field"><span>Add a tag</span><input className="tool-input" value={customTag} onChange={(e) => setCustomTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }} placeholder="Type a relevant tag" /></label><button className="tool-secondary-button" type="button" onClick={addTag}>Add tag</button></div>
        <div className="suite-actions"><button className="tool-secondary-button" type="button" onClick={() => void copy()} disabled={!tags.length}>Copy comma-separated tags</button><button className="tool-secondary-button" type="button" onClick={download} disabled={!tags.length}>Download .txt</button><button className="tool-secondary-button" type="button" onClick={() => { setTags([]); setStatus("Tag list cleared."); setError(""); }} disabled={!tags.length}>Clear tags</button></div>
        {status && <p className="suite-message" role="status">{status}</p>}
        <p className="suite-muted">These are text-based suggestions, not search data or performance predictions. Use only accurate tags; adding tags does not guarantee discovery, ranking, or views.</p>
      </section>
    </div>
  </div></ToolShell>;
}
