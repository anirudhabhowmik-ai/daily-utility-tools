import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import DiceRoller from "./DiceRoller";

export const metadata: Metadata = {
  title: "Free Online Dice Roller – Roll d4, d6, d20 & More | ToolsAB",
  description: "Roll tabletop dice with d% notation, modifiers, per-die results, and secure browser randomness. Review recent rolls or export a record.",
  alternates: { canonical: "/tools/dice-roller" },
};

export default function DiceRollerPage() {
  return (
    <ToolLandingPage
      title="Dice Roller"
      category="Everyday Tools"
      summary="Roll common tabletop dice or build an expression such as 2d6+1d4-2. Inspect every die, revisit your recent rolls, or export the result; rolls stay in your browser."
      toolContent={<DiceRoller />}
      highlights={[
        "Use d4, d6, d8, d10, d12, d20, d100, or d% presets, or enter your own expression.",
        "Combine multiple dice, different side counts, and positive or negative modifiers.",
        "Review individual dice results alongside the total.",
        "Revisit up to 10 rolls from this page session or export a roll as JSON.",
        "Rolls use cryptographic randomness provided by your browser and are not uploaded.",
      ]}
      steps={[
        "Enter a dice expression, such as 2d6+1 or d20-2, or choose a preset.",
        "Select Roll dice or press Enter while editing the expression.",
        "Review the total and the values rolled for each die.",
      ]}
      faqs={[
        {
          question: "Which dice expressions are supported?",
          answer: "Use terms such as d20, d%, 2d6, and fixed modifiers like +3 or -2. Combine terms with plus and minus signs, for example 2d6+1d4-2.",
        },
        {
          question: "How many dice can I roll at once?",
          answer: "The roller accepts up to 100 dice in one expression, with each die ranging from 2 to 1,000 sides.",
        },
        {
          question: "Are the results generated on a server?",
          answer: "No. The dice are generated in your browser using its cryptographic random-number API; the expression and results stay on this page.",
        },
      ]}
      note="This tool supports ordinary numbered dice. It does not interpret special notation such as advantage, exploding dice, or reroll rules."
    />
  );
}
