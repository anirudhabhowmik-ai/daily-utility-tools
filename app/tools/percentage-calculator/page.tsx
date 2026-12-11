
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import PercentageCalculator from "./PercentageCalculator";

export const metadata: Metadata = {
  title: "Free Percentage Calculator – Calculate Percentages Online | ToolsAB",
  description:
    "Calculate percentages online for free. Find a percentage of a number, percentage increase or decrease, percentage difference and more with this easy calculator.",
  alternates: {
    canonical: "https://toolsab.com/tools/percentage-calculator",
  },
};

export default function PercentageCalculatorPage() {
  return (
    <ToolLandingPage
      toolContent={<PercentageCalculator />}
      title="Free Online Percentage Calculator"
      summary="Calculate percentages quickly with four useful calculation methods. Find a percentage of a number, work out what percentage one value is of another, calculate percentage changes, or increase and decrease values by a percentage."
      highlights={[
        "Calculate a percentage of any number.",
        "Find what percentage one number is of another.",
        "Calculate percentage increases and decreases.",
        "Increase or decrease a number by a chosen percentage.",
        "View the calculation formula alongside your result.",
        "Use the calculator instantly without an account.",
      ]}
      steps={[
        "Choose the percentage calculation you need.",
        "Enter the required numbers in the input fields.",
        "View your result instantly as you change the values.",
        "Use the example calculations to try common percentage problems.",
      ]}
      faqs={[
        {
          question: "How do I calculate a percentage of a number?",
          answer:
            "Divide the percentage by 100 and multiply the result by the number. For example, 20% of 500 is (20 ÷ 100) × 500 = 100.",
        },
        {
          question: "How do I find what percentage one number is of another?",
          answer:
            "Divide the first number by the second number and multiply by 100. For example, 25 is 25% of 100.",
        },
        {
          question: "How do I calculate percentage increase?",
          answer:
            "Subtract the original value from the new value, divide the difference by the absolute original value, and multiply by 100. A positive result represents an increase.",
        },
        {
          question: "How do I calculate percentage decrease?",
          answer:
            "Subtract the new value from the original value, divide the difference by the absolute original value, and multiply by 100 to express the decrease as a positive percentage.",
        },
        {
          question: "What is the difference between percentage change and percentage difference?",
          answer:
            "Percentage change measures how a value changes relative to an original value. Percentage difference commonly compares two values using their average as the reference. This calculator's percentage change mode uses the original value as its reference.",
        },
        {
          question: "Can I calculate discounts with this percentage calculator?",
          answer:
            "Yes. Select Increase / Decrease, enter the original price, enter the discount percentage, and select Decrease by percentage to calculate the price after the discount.",
        },
        {
          question: "Can I use negative numbers?",
          answer:
            "Yes. The calculator accepts negative values. However, the percentage change calculation requires a non-zero original value.",
        },
        {
          question: "Is this percentage calculator free?",
          answer:
            "Yes. You can use all four calculation methods for free in your browser without creating an account or installing software.",
        },
      ]}
      note="Percentage calculations are mathematical estimates based on the values entered. Check the original figures and applicable rounding rules when using results for financial or business calculations."
    />
  );
}
