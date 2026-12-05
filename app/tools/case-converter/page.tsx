import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CaseConverter from "./CaseConverter";

export const metadata: Metadata = {
  title: "Free Case Converter – Uppercase, camelCase & More | ToolsAB",
  description: "Convert Unicode text into nine capitalization and naming styles with locale-aware casing for English, Turkish, Azerbaijani, or Lithuanian.",
  alternates: { canonical: "/tools/case-converter" },
};

export default function Page() {
  return (
    <ToolLandingPage
      title="Case Converter"
      category="Text & Writing"
      summary="Convert a text sample into common capitalization and naming styles. Preview nine Unicode-aware variations, choose a casing locale, and copy any result individually or as a complete comparison."
      toolContent={<CaseConverter />}
      highlights={[
        "Preview nine Unicode-aware case styles at once as you edit your source text.",
        "Select browser-default, English, Turkish, Azerbaijani, or Lithuanian casing rules.",
        "Use word-based formats for code identifiers and labels.",
        "Copy an individual variation or download the complete comparison.",
      ]}
      steps={[
        "Enter or paste the text you want to transform.",
        "Choose a locale if you need language-specific casing and review the variations.",
        "Copy one version or download the complete comparison.",
      ]}
      faqs={[
        { question: "How are camelCase and snake_case created?", answer: "The converter detects sequences of letters and numbers as words, then joins them using capitalization or underscores. Punctuation is not carried into these word-based styles." },
        { question: "Does Title Case preserve my original capitalization?", answer: "No. Title Case starts from lowercase text and capitalizes word starts after whitespace and selected opening punctuation." },
        { question: "How is Unicode handled?", answer: "The tool iterates code points rather than UTF-16 halves, counts Unicode code points in the source, and uses locale-aware casing. Some uppercase mappings expand to multiple characters." },
        { question: "Is the text uploaded?", answer: "No. Case conversion runs immediately in your browser." },
      ]}
      note="Capitalization conventions vary between style guides and programming languages. Check the result against your project's naming rules."
    />
  );
}
