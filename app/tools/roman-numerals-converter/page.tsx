import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RomanNumeralsConverter from "./RomanNumeralsConverter";

export const metadata: Metadata = {
  title: "Roman Numerals Converter – Numbers to Roman Numerals | ToolsAB",
  description: "Convert integers to standard Roman numerals or validate Roman numerals and read their number values, from 1 to 3,999.",
  alternates: { canonical: "/tools/roman-numerals-converter" },
};

export default function RomanNumeralsConverterPage() {
  return <ToolLandingPage title="Roman Numerals Converter" category="Number tools" toolContent={<RomanNumeralsConverter />}
    summary="Translate integers into standard Roman numeral notation and convert valid numerals back into numbers. The converter checks conventional spelling rather than accepting any sequence of Roman-symbol letters."
    highlights={["Convert in both directions", "Validate conventional subtractive notation", "Accept lower- or uppercase Roman numeral input", "Support the standard range from 1 through 3,999", "Copy results with one click"]}
    steps={["Choose number-to-Roman or Roman-to-number mode.", "Enter a whole number or Roman numeral.", "Review the result or the validation message.", "Copy the converted value if you need it elsewhere."]}
    faqs={[
      { question: "Which numbers are supported?", answer: "This converter supports standard Roman numerals from 1 (I) through 3,999 (MMMCMXCIX). Zero, negative numbers, fractions, and larger extended forms are not included." },
      { question: "Are lowercase numerals accepted?", answer: "Yes. Roman numeral input is case-insensitive; a valid lowercase entry is interpreted in the usual uppercase notation." },
      { question: "Why is a sequence such as IIII rejected?", answer: "The converter checks standard subtractive notation, where four is IV rather than IIII. It rejects noncanonical spellings even when their symbols could be summed." },
      { question: "Does this conversion use an online service?", answer: "No. Validation and conversion run locally in your browser." },
    ]}
    note="Roman numerals do not have a standard zero symbol or a single universally adopted way to represent arbitrarily large numbers. This tool deliberately follows the common modern notation for values 1–3,999." />;
}
