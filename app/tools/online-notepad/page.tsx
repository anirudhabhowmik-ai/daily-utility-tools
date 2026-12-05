import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import OnlineNotepad from "./OnlineNotepad";

export const metadata: Metadata = {
  title: "Online Notepad – Private Browser Text Editor | ToolsAB",
  description: "Write plain-text notes in a browser notepad with local auto-save, word and character counts, copy, and text-file download.",
  alternates: { canonical: "/tools/online-notepad" },
};

export default function OnlineNotepadPage() {
  return <ToolLandingPage title="Online Notepad" category="Writing & notes" toolContent={<OnlineNotepad />}
    summary="Use a lightweight plain-text notepad for quick drafts, lists, and temporary notes. It auto-saves in the current browser when local storage is available, and lets you copy or download your text."
    highlights={["Edit plain text directly in the browser", "Auto-save on the current device using local storage", "See word, character, and line counts", "Copy all text or download a .txt file", "No account or cloud synchronization"]}
    steps={["Type or paste text into the editor.", "Your note is saved automatically in this browser when storage is available.", "Use Copy note or Download .txt to keep or move a copy.", "Use Reset to clear the editor and its locally saved note."]}
    faqs={[
      { question: "Where are my notes stored?", answer: "This notepad uses local storage in the current browser on the current device. It does not sync notes between browsers or devices." },
      { question: "Will my note still be here later?", answer: "Usually, yes, in the same browser profile unless its site data is cleared or storage is unavailable. Download a text copy for anything important." },
      { question: "Are notes encrypted?", answer: "No. Browser local storage is not encrypted by this tool. Avoid entering passwords, financial details, or other sensitive information, particularly on shared devices." },
      { question: "Can I use formatting?", answer: "The editor stores plain text only. It preserves line breaks but does not provide rich text, collaboration, or cloud backup." },
    ]}
    note="Your note stays in this browser’s local storage and is not encrypted or backed up. Clearing browser data, using private browsing, or changing devices may remove access. Download important notes and do not use this notepad for secrets." />;
}
