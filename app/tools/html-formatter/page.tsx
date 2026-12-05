import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import HtmlFormatter from "./HtmlFormatter";

export const metadata: Metadata = {
  title: "HTML Formatter Online | ToolsAB",
  description: "Format HTML markup into a readable indented layout using your browser's HTML parser, then copy or download the result.",
  alternates: { canonical: "/tools/html-formatter" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<HtmlFormatter />} title="HTML Formatter" category="Developer Tools" summary="Reindent HTML markup with configurable spacing and text/attribute escaping using the browser's built-in parser. Review normalized output before copying it." highlights={["Choose 2, 4, or 8-space indentation.", "Toggle escaping for text nodes and attribute values; both are enabled by default.", "Preserve comments where the browser parser retains them."]} steps={["Paste markup into the HTML source editor.", "Choose indentation and keep escaping enabled for well-formed output.", "Format and review parser-normalized markup.", "Copy or download the document."]} faqs={[{ question: "Will the output exactly match my original source?", answer: "No. Browsers can repair and normalize malformed or nonstandard HTML during parsing." }, { question: "Does escaping make this a sanitizer?", answer: "No. This is a formatter, not a security sanitizer. Do not rely on it to make untrusted HTML safe to render." }]} note="Processing uses the local browser HTML parser. Escaping controls affect formatting output only; the tool does not validate accessibility or sanitize markup." />;
}
