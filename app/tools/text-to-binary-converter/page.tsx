import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import TextToBinaryConverter from "./TextToBinaryConverter";

export const metadata: Metadata = {
  title: "Text to Binary Converter | UTF-8 Text and Binary Translator | ToolsAB",
  description: "Convert text to binary and decode binary back to text online. Supports Unicode through UTF-8, validates byte groups, and runs in your browser.",
  alternates: { canonical: "/tools/text-to-binary-converter" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<TextToBinaryConverter />} title="Text to Binary Converter" category="Developer Tools" summary="Translate text into readable 8-bit binary groups or decode binary bytes back to UTF-8 text. The converter handles Unicode, reports malformed input, and keeps conversion in your browser." highlights={["Encode any Unicode text as its UTF-8 bytes.", "Decode binary input with spaces or line breaks between bytes.", "Validate 8-bit groups and report invalid UTF-8 instead of silently changing the result.", "Copy or download the converted output."]} steps={["Choose Text to binary or Binary to text.", "Enter text or binary byte groups in the input box.", "Convert and review the result and byte count.", "Copy the result or download it as a text file."]} faqs={[{ question: "Does the tool support emojis and non-English text?", answer: "Yes. Text is converted through UTF-8, so multi-byte characters are represented by multiple binary bytes." }, { question: "Can I separate binary bytes with spaces?", answer: "Yes. Spaces, tabs, and line breaks are ignored, but each byte must still contain exactly eight bits." }]} note="Binary output represents UTF-8 bytes, not a character-code chart. For example, a single visible character may need multiple bytes." />;
}
