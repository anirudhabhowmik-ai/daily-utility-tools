import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RandomNameGenerator from "./RandomNameGenerator";

export const metadata: Metadata = {
  title: "Free Random Name Generator – Character Name Ideas | ToolsAB",
  description: "Generate distinct name ideas from curated sample lists. Filter by region and first initial, reuse a seed, and export text or CSV locally.",
  alternates: { canonical: "/tools/random-name-generator" },
};

export default function Page() {
  return (
    <ToolLandingPage
      title="Random Name Generator"
      category="Text & Writing"
      summary="Brainstorm names for fictional characters, examples, or temporary project placeholders. Filter curated sample names by region and first-name initial, generate a distinct batch, and reproduce or export it using an optional seed."
      toolContent={<RandomNameGenerator />}
      highlights={[
        "Browse Global, Indian, Japanese, Arabic, and Spanish sample lists.",
        "Filter by first-name initial and see how many combinations remain.",
        "Generate up to 100 unique combinations with an optional repeatable seed.",
        "Copy or download plain text or CSV without sending data to a server.",
      ]}
      steps={[
        "Choose a name sample and optional first-name initial filter.",
        "Set the batch size and optionally enter a seed.",
        "Generate distinct combinations and choose text or CSV output.",
        "Copy or download the results for further editing.",
      ]}
      faqs={[
        { question: "Are the names culturally representative or verified?", answer: "No. The regional choices are small curated sample lists intended for brainstorming, not comprehensive cultural references or a name database." },
        { question: "Can the same name appear twice in a batch?", answer: "No. The generator returns distinct first-and-last-name combinations within each batch." },
        { question: "Can I create the same list again?", answer: "Yes. Use the same region, initial filter, batch size, and non-empty seed to reproduce the batch." },
        { question: "Does the tool send my choices anywhere?", answer: "No. Name combinations are created locally in your browser." },
      ]}
      note="Review names for spelling, pronunciation, cultural context, and suitability before using them in a published or professional context."
    />
  );
}
