import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import HtmlEntityDecoder from "./HtmlEntityDecoder";

export const metadata: Metadata = {
  title: "HTML Entity Decoder Online | Decode HTML Codes | ToolsAB",
  description: "Decode HTML entities such as &amp; and numeric character references, or encode special characters for HTML. Process text locally in your browser.",
  alternates: { canonical: "/tools/html-entity-decoder" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<HtmlEntityDecoder />} title="HTML Entity Decoder" category="Developer Tools" summary="Decode HTML named and numeric character references into readable text, or encode special characters before placing text in HTML. The result is displayed as plain text and processed locally." highlights={["Decode common named entities and decimal or hexadecimal character references.", "Encode ampersands, angle brackets, quotes, and apostrophes.", "Switch directions without leaving the page.", "Copy the result while keeping input in your browser."]} steps={["Choose Decode or Encode.", "Paste the source text into the input box.", "Convert and review the plain-text result.", "Copy the output into your editor or workflow."]} faqs={[{ question: "Which characters are encoded?", answer: "Encode mode replaces ampersands, less-than and greater-than signs, quotation marks, and apostrophes with HTML-safe references." }, { question: "Is the decoded output safe to insert into a webpage?", answer: "Decoding is not HTML sanitization. Treat decoded text as untrusted and do not insert it into a page as HTML without a separate, appropriate sanitization step." }]} note="This tool converts character references; it does not validate or sanitize HTML documents." />;
}
