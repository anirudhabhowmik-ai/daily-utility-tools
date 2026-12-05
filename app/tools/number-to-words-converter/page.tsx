import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import NumberToWordsConverter from "./NumberToWordsConverter";

export const metadata: Metadata = {
  title: "Number to Words Converter – Spell Out Integers | ToolsAB",
  description: "Write whole numbers in English words, from zero to 999 quadrillion, including negative integers. Copy or download the result.",
  alternates: { canonical: "/tools/number-to-words-converter" },
};

export default function NumberToWordsConverterPage() {
  return <ToolLandingPage title="Number to Words Converter" category="Number tools" toolContent={<NumberToWordsConverter />}
    summary="Spell out an integer in English for a document, lesson, or quick reference. The converter supports negative values and large numbers up to 999 quadrillion, with an explicit range and whole-number validation."
    highlights={["Convert positive and negative whole numbers", "Support values through 999,999,999,999,999,999", "Accept commas as optional digit-grouping separators", "Copy the words or download a plain-text file", "Keep calculation local in your browser"]}
    steps={["Enter an integer, with optional grouping commas.", "Review the spelled-out wording and any validation message.", "Copy the result or download it as a text file."]}
    faqs={[
      { question: "Can this spell out decimals or cents?", answer: "No. This converter accepts whole numbers only. Entering a decimal point or fraction produces a validation message." },
      { question: "Are negative numbers supported?", answer: "Yes. A leading minus sign is converted to the word “negative” followed by the number wording." },
      { question: "Which wording convention is used?", answer: "The converter uses common US-style English wording, such as “one hundred five,” without “and” between hundreds and tens. Regional and style-guide conventions can differ." },
      { question: "Is my number uploaded?", answer: "No. The conversion is calculated in your browser; the number is not sent to a conversion API." },
    ]}
    note="Number wording varies by country and editorial style, especially for “and,” hyphenation, and currency. This tool spells plain integers; it does not format currencies, checks, or decimal amounts." />;
}
