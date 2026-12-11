
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ScientificCalculator from "./ScientificCalculator";

export const metadata: Metadata = {
  title: "Free Scientific Calculator Online – Advanced Math Calculator | ToolsAB",
  description:
    "Use this free online scientific calculator for trigonometry, logarithms, powers, square roots, factorials and everyday mathematical calculations. Supports DEG and RAD modes.",
  alternates: {
    canonical: "https://toolsab.com/tools/scientific-calculator",
  },
};

export default function ScientificCalculatorPage() {
  return (
    <ToolLandingPage
      toolContent={<ScientificCalculator />}
      title="Free Online Scientific Calculator"
      summary="Perform scientific and mathematical calculations directly in your browser. Calculate trigonometric functions, logarithms, powers, square roots, factorials and more without installing software."
      highlights={[
        "Calculate sine, cosine, tangent and inverse trigonometric functions.",
        "Switch between degrees (DEG) and radians (RAD).",
        "Calculate logarithms, natural logarithms, powers and square roots.",
        "Use mathematical constants such as pi and Euler's number.",
        "Perform calculations instantly without creating an account.",
      ]}
      steps={[
        "Enter a mathematical expression using the calculator buttons.",
        "Choose DEG or RAD depending on the angle unit you need.",
        "Use scientific functions such as sin, cos, tan, log and ln.",
        "Press the equals button to calculate the result.",
        "Press AC to clear the calculator and start again.",
      ]}
      faqs={[
        {
          question: "What is a scientific calculator?",
          answer:
            "A scientific calculator is used for mathematical operations beyond basic addition, subtraction, multiplication and division. It includes functions such as trigonometry, logarithms, powers, roots and factorials.",
        },
        {
          question: "What is the difference between DEG and RAD?",
          answer:
            "DEG means degrees and RAD means radians. Both are units for measuring angles. Choose the mode that matches the angle values in your calculation.",
        },
        {
          question: "Can I calculate sine, cosine and tangent?",
          answer:
            "Yes. The calculator supports sin, cos and tan, along with their inverse functions asin, acos and atan.",
        },
        {
          question: "Does this calculator support logarithms?",
          answer:
            "Yes. Use log for base-10 logarithms and ln for natural logarithms.",
        },
        {
          question: "Can I use this scientific calculator on my phone?",
          answer:
            "Yes. The calculator is designed to work on desktop computers, tablets and mobile browsers.",
        },
        {
          question: "Are my calculations uploaded to a server?",
          answer:
            "The calculations are performed in your browser. The calculator does not require an account or ask you to upload your expressions.",
        },
      ]}
      note="Results depend on the expression and selected angle mode. Check parentheses, angle units and mathematical input before using results in important calculations."
    />
  );
}
