import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import LoremIpsumGenerator from "./LoremIpsumGenerator";

export const metadata: Metadata = {
  title: "Free Lorem Ipsum Generator – Custom Placeholder Text | ToolsAB",
  description: "Generate Lorem Ipsum with practical length presets and repeatable seeds. Copy or download plain text or escaped HTML locally.",
  alternates: { canonical: "/tools/lorem-ipsum-generator" },
};

export default function Page() {
  return (
    <ToolLandingPage
      title="Lorem Ipsum Generator"
      category="Text & Writing"
      summary="Create placeholder copy for web layouts, wireframes, print mockups, and early product drafts. Start from a practical preset, fine-tune paragraph count and length, reuse a seed to reproduce a batch, and export plain text or escaped HTML."
      toolContent={<LoremIpsumGenerator />}
      highlights={[
        "Start with UI copy, balanced, or long-form length presets, then adjust the 1–20 paragraph and 20–300 word controls.",
        "Choose whether the first paragraph opens with “Lorem ipsum.”",
        "Reuse an optional seed to reproduce the same generated batch.",
        "Copy or download plain text and HTML-escaped paragraphs locally.",
      ]}
      steps={[
        "Choose a practical preset or set paragraph count and approximate length.",
        "Optionally enter a seed to repeat the same output later.",
        "Choose whether to begin with the familiar Lorem ipsum phrase.",
        "Generate, review the word and character counts, then copy or download the selected format.",
      ]}
      faqs={[
        { question: "Will each paragraph have exactly the selected word count?", answer: "The chosen count is a target. Paragraph lengths vary slightly to create less repetitive sample copy." },
        { question: "Can I reproduce a generated batch?", answer: "Yes. Reuse the same non-empty seed and settings. Leave the seed empty for a fresh random sequence." },
        { question: "Can I paste the HTML directly into a page?", answer: "Yes. Enable escaped HTML paragraphs to wrap each paragraph in a p element. Text content is HTML-escaped before export." },
        { question: "Is my generated text saved or uploaded?", answer: "No. Generation happens in your browser, and your result is not sent to a ToolsAB server." },
      ]}
      note="Lorem ipsum is only placeholder copy. Replace it with reviewed, accessible content before publishing a finished page."
    />
  );
}
