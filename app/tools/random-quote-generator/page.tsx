import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RandomQuoteGenerator from "./RandomQuoteGenerator";

export const metadata: Metadata = {
  title: "Free Random Quote Generator – Original Quote Ideas | ToolsAB",
  description: "Generate distinct original quote-style ideas by theme. Reproduce a seeded batch and export formatted text or JSON locally.",
  alternates: { canonical: "/tools/random-quote-generator" },
};

export default function Page() {
  return (
    <ToolLandingPage
      title="Random Quote Generator"
      category="Text & Writing"
      summary="Create original quote-style phrases from short text fragments grouped by theme. Filter by tone, generate a distinct batch, reproduce it with a seed, and export formatted text or JSON—without attributing the output to a real person."
      toolContent={<RandomQuoteGenerator />}
      highlights={[
        "Filter by Motivation, Creativity, Kindness, or Wisdom.",
        "Generate up to 20 distinct original lines at a time.",
        "Reuse an optional seed to reproduce the same batch.",
        "Copy or download formatted text or JSON generated locally.",
      ]}
      steps={[
        "Select a theme and batch size.",
        "Optionally set a seed to make the output repeatable.",
        "Generate and review the distinct original combinations.",
        "Choose formatted text or JSON, then copy or download.",
      ]}
      faqs={[
        { question: "Are these quotes from famous authors?", answer: "No. The tool creates original lines by combining text fragments and does not attribute them to real people." },
        { question: "Can I use a generated line in published writing?", answer: "You can use the tool for inspiration, but review and edit each line for originality, accuracy, and fit before publishing." },
        { question: "Can I generate the same batch again?", answer: "Yes. Keep the same theme, count, and non-empty seed to reproduce it." },
        { question: "Is my selected theme saved?", answer: "No. The selection and generated text stay in the current browser session and are not uploaded." },
      ]}
      note="Generated phrases are creative prompts, not sourced quotations or professional advice."
    />
  );
}
