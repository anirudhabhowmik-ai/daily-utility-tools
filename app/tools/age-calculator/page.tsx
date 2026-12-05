import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import AgeCalculator from "./AgeCalculator";

export const metadata: Metadata = {
  title: "Free Age Calculator – Exact Age in Years, Months & Days | ToolsAB",
  description:
    "Calculate your exact age in years, months, and days. See total days lived and the date of your next birthday with this free age calculator.",
  alternates: { canonical: "/tools/age-calculator" },
};

export default function AgeCalculatorPage() {
  return (
    <ToolLandingPage
      title="Age Calculator"
      category="Everyday Tools"
      summary="Find your age on any date—not just today. Enter your date of birth and a calculation date to see your age in years, months, and days, along with total days lived and the next birthday."
      toolContent={<AgeCalculator />}
      highlights={[
        "Calculate age for today or any date you choose.",
        "See the full years, months, and days breakdown.",
        "Check total days lived and days until the next birthday.",
        "Dates are calculated locally in your browser.",
      ]}
      steps={[
        "Enter your date of birth.",
        "Choose the date you want to calculate your age on, or leave it set to today.",
        "Select Calculate age to view your breakdown and next birthday.",
      ]}
      faqs={[
        {
          question: "Can I calculate my age on a past or future date?",
          answer: "Yes. Set the calculation date to any valid date on or after your birth date.",
        },
        {
          question: "How are months and days counted?",
          answer: "The calculator counts completed calendar years and months first, then the remaining days. If a month does not have the original day number, it uses that month's last day.",
        },
        {
          question: "Is my date of birth uploaded?",
          answer: "No. The calculation runs in your browser; the dates are not sent to a ToolsAB server.",
        },
      ]}
      note="This calculator uses calendar dates rather than time of birth, so it does not calculate age to the hour or minute."
    />
  );
}
