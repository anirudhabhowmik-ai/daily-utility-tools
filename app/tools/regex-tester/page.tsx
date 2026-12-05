import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RegexTester from "./RegexTester";

export const metadata: Metadata = {
  title: "Online Regex Tester for JavaScript | ToolsAB",
  description: "Test JavaScript regular expressions against sample text, inspect match positions and capture groups, and preview replacements locally.",
  alternates: { canonical: "/tools/regex-tester" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<RegexTester />} title="Regex Tester" category="Developer Tools" summary="Test JavaScript regular expressions against sample text as you edit. Inspect matches and capture groups, compare common and advanced flags, and preview replacement output locally." highlights={["Toggle JavaScript flags, including global, case-insensitive, multiline, dot-all, Unicode, indices, and sticky modes.", "Inspect match text, character offsets, and capture groups.", "Preview replacement strings and export match details; the on-screen list is capped at 500."]} steps={["Enter sample text and a JavaScript regular expression.", "Choose supported flags and enter an optional replacement.", "Review matches, capture groups, and the live replacement preview.", "Copy replacement output or download the match list."]} faqs={[{ question: "Which regex syntax does this use?", answer: "Patterns use the JavaScript RegExp engine in your current browser. Flag availability depends on browser support." }, { question: "How many matches are shown?", answer: "The tester displays up to 500 match rows. JavaScript regex evaluation is performed in the page and may take time for expensive patterns." }]} note="Patterns run locally. This is not a cross-language regex tester; JavaScript syntax and browser engine support determine behavior." />;
}
