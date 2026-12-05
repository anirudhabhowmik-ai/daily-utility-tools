
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RandomNumberGenerator from "./RandomNumberGenerator";

export const metadata: Metadata = {
  title: "Random Number Generator Online – Free & Secure | ToolsAB",
  description:
    "Generate random numbers online for free. Choose a minimum and maximum, generate multiple unique numbers, exclude numbers and download your results.",
  alternates: {
    canonical: "/tools/random-number-generator",
  },
};

export default function RandomNumberGeneratorPage() {
  return (
    <ToolLandingPage
      title="Random Number Generator"
      summary="Generate random integers within a custom range. Choose how many numbers you need, avoid duplicates, exclude specific values and copy or download your results."
      toolContent={<RandomNumberGenerator />}
      highlights={[
        "Generate random integers within a custom range",
        "Generate up to 1,000 numbers at once",
        "Generate unique numbers without duplicates",
        "Exclude specific numbers from results",
        "Copy results or download them as a TXT file",
        "Use browser-based cryptographic randomness",
        "No account or backend required",
      ]}
      steps={[
        "Enter your minimum and maximum numbers.",
        "Choose how many random numbers you want.",
        "Enable Unique Numbers Only if you do not want duplicates.",
        "Optionally enter numbers to exclude.",
        "Click Generate Random Numbers and copy or download your results.",
      ]}
      faqs={[
        {
          question: "Is this random number generator free?",
          answer:
            "Yes. You can generate random numbers for free without creating an account.",
        },
        {
          question: "Can I generate multiple random numbers?",
          answer:
            "Yes. You can generate between 1 and 1,000 numbers in one operation.",
        },
        {
          question: "Can I generate numbers without duplicates?",
          answer:
            "Yes. Enable Unique Numbers Only. The requested quantity must not exceed the number of available values in your selected range after exclusions.",
        },
        {
          question: "Can I exclude certain numbers?",
          answer:
            "Yes. Enter numbers separated by commas or spaces. Numbers within your selected range will be excluded from the results.",
        },
        {
          question: "Is the random number generation secure?",
          answer:
            "The tool uses the browser Web Crypto API to generate random integer values. This provides stronger randomness than Math.random(), but the tool is not intended to replace a formally audited lottery or gambling system.",
        },
        {
          question: "Are my settings or results uploaded?",
          answer:
            "No. Number generation takes place locally in your browser. This tool does not require an account or send your generated results to a ToolsAB server.",
        },
      ]}
      note="The generator produces random integers, not decimal values. Results are generated in your browser using the Web Crypto API."
    />
  );
}
