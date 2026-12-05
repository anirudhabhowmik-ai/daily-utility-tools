import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RandomDecisionMaker from "./RandomDecisionMaker";

export const metadata: Metadata = {
  title: "Free Random Decision Maker – Choose Between Options | ToolsAB",
  description: "Choose randomly from weighted options, exclude choices with zero weight, and export a replayable decision record with an optional seed.",
  alternates: { canonical: "/tools/random-decision-maker" },
};

export default function RandomDecisionMakerPage() {
  return (
    <ToolLandingPage
      title="Random Decision Maker"
      category="Everyday Tools"
      summary="Draw one or several options from a weighted list. Use secure randomness by default or provide a seed for repeatable results, then export a replay record."
      toolContent={<RandomDecisionMaker />}
      highlights={[
        "Pick a single option or request several results at once.",
        "Set optional weights with the format Choice | 3, or use weight 0 to exclude an option.",
        "Choose whether an option may be selected more than once.",
        "Leave the seed blank for secure random selection or provide one to reproduce the draw.",
        "Export the choices, weights, settings, seed, and selected results as JSON.",
      ]}
      steps={[
        "Enter one choice on each line.",
        "Optionally add a positive weight after a vertical bar, such as Dinner out | 2.",
        "Set how many results you want and whether repeats are allowed.",
        "Optionally enter a replay seed, then select Make a decision.",
        "Export the JSON record to preserve the inputs and result.",
      ]}
      faqs={[
        {
          question: "How do weighted choices work?",
          answer: "A line without a weight has weight 1. A line ending in | 3 has three times the chance of being selected as a weight-1 choice in a draw. Weight 0 excludes a choice.",
        },
        {
          question: "Can I select more than one choice?",
          answer: "Yes. Choose up to 100 results. With repeats disabled, each positive-weight option can be selected at most once; with repeats enabled, the same option may appear multiple times.",
        },
        {
          question: "Are blank lines included as options?",
          answer: "No. Empty lines are ignored, and each non-empty line is treated as its own choice.",
        },
      ]}
      note="With the seed blank, draws use browser cryptographic randomness. Seeded results are deterministic for the same choices, weights, settings, and seed, but are not cryptographically random."
    />
  );
}
