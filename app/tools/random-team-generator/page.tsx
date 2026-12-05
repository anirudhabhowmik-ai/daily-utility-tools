import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RandomTeamGenerator from "./RandomTeamGenerator";

export const metadata: Metadata = {
  title: "Free Random Team Generator – Balance Groups Online | ToolsAB",
  description: "Shuffle a group into balanced teams or exact-size teams, see any unassigned remainder, and export assignments as CSV.",
  alternates: { canonical: "/tools/random-team-generator" },
};

export default function RandomTeamGeneratorPage() {
  return (
    <ToolLandingPage
      title="Random Team Generator"
      category="Everyday Tools"
      summary="Shuffle a group for a class, project, game, or meeting. Choose a team count or target size, balance all participants, or leave remainders unassigned for manual placement."
      toolContent={<RandomTeamGenerator />}
      highlights={[
        "Enter names one per line and ignore blank lines.",
        "Choose a target number of teams or people per team.",
        "Balance every participant across teams or make full-size teams and list the remainder separately.",
        "Export assignments as CSV; names stay in your browser.",
      ]}
      steps={[
        "Add at least two people, one name on each line.",
        "Choose Number of teams or People per team.",
        "Set the count or target size. In size mode, choose how to handle a remainder.",
        "Review the assignments or export them as CSV.",
      ]}
      faqs={[
        {
          question: "Will the teams be the same size?",
          answer: "Balanced mode assigns everyone to teams whose sizes differ by at most one. You can instead create only full-size teams and review the remainder separately.",
        },
        {
          question: "What happens if I request more teams than people?",
          answer: "The tool reports a validation message rather than silently reducing the requested number of teams.",
        },
        {
          question: "Are names stored or shared?",
          answer: "No. Names and assignments remain in your browser page and are not uploaded to a ToolsAB server.",
        },
      ]}
      note="Enter each participant on a separate line. If the same name appears more than once, each line is treated as a separate participant. Team shuffling uses browser cryptographic randomness."
    />
  );
}
