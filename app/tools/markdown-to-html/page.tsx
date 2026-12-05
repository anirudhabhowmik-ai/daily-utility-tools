import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import MarkdownToHtml from "./MarkdownToHtml";

export const metadata: Metadata = {
  title: "Free Markdown to HTML Converter – Safe Preview | ToolsAB",
  description: "Convert supported Markdown syntax, including simple tables and task lists, into safe HTML. Preview and export body markup or a standalone document locally.",
  alternates: { canonical: "/tools/markdown-to-html" },
};

export default function Page() {
  return (
    <ToolLandingPage
      title="Markdown to HTML"
      category="Text & Writing"
      summary="Turn supported Markdown formatting into HTML you can inspect before using. Preview escaped markup, convert task lists and simple tables, and optionally wrap the result in a standalone document with a custom title."
      toolContent={<MarkdownToHtml />}
      highlights={[
        "Preview the HTML source and rendered result as you edit.",
        "Convert ATX and setext headings, standard and task lists, simple tables, emphasis, links, blockquotes, and fenced code.",
        "Raw HTML in source text is escaped rather than interpreted.",
        "Copy body markup or download a standalone HTML document with a custom title.",
      ]}
      steps={[
        "Paste or write Markdown in the source field.",
        "Review the generated markup and its safe preview.",
        "Enable a standalone document and set its title if needed.",
        "Copy the HTML or download the body markup or complete .html document.",
      ]}
      faqs={[
        { question: "Which Markdown features are supported?", answer: "The converter supports ATX and setext headings, paragraphs, bold and italic text, strikethrough, inline and fenced code, simple pipe tables, task and standard ordered or unordered lists, blockquotes, horizontal rules, and HTTP(S) or mailto links." },
        { question: "Does the preview execute HTML from my input?", answer: "No. Raw HTML is escaped. Links are limited to HTTP(S) and mailto protocols, and unsupported link targets are rendered as plain text." },
        { question: "Does this converter upload my Markdown?", answer: "No. Conversion and preview happen locally in your browser." },
      ]}
      note="This lightweight converter does not support nested lists, images, or every Markdown extension. Check the output when moving it into a different renderer."
    />
  );
}
