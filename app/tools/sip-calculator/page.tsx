import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import SIPCalculator from "./SIPCalculator";

export const metadata: Metadata = {
  title: "Free SIP Calculator – Calculate Mutual Fund Returns | ToolsAB",
  description:
    "Calculate estimated SIP returns online with our free SIP calculator. Enter your monthly investment, expected annual return and investment period to estimate your future value and potential gains.",
  alternates: {
    canonical: "https://toolsab.com/tools/sip-calculator",
  },
};

export default function SIPCalculatorPage() {
  return (
    <ToolLandingPage
      toolContent={<SIPCalculator />}
      title="Free SIP Calculator"
      summary="Estimate the potential growth of your monthly mutual fund investments with this free SIP calculator. Adjust your monthly contribution, expected annual return and investment period to see your estimated investment value and potential returns."
      highlights={[
        "Calculate estimated SIP maturity value and potential returns.",
        "Adjust monthly investments and expected annual returns.",
        "Compare your total investment with estimated gains.",
        "View an investment breakdown in Indian rupees.",
        "Copy your calculation for future reference.",
        "Use the calculator without creating an account.",
      ]}
      steps={[
        "Enter the amount you want to invest every month.",
        "Set an assumed annual rate of return.",
        "Choose your investment duration in years.",
        "Review the estimated future value, total investment and potential returns.",
        "Copy the calculation if you want to save the result.",
      ]}
      faqs={[
        {
          question: "What is a SIP?",
          answer:
            "A Systematic Investment Plan (SIP) is a way to invest a fixed amount regularly, usually every month, in a mutual fund. It allows investors to spread their investments over time instead of investing one large amount at once.",
        },
        {
          question: "How does this SIP calculator work?",
          answer:
            "The calculator uses your monthly investment, assumed annual rate of return and investment duration to estimate the future value. It applies monthly compounding and assumes each instalment is invested at the end of the month.",
        },
        {
          question: "Are SIP calculator returns guaranteed?",
          answer:
            "No. Mutual fund returns depend on market performance and are not guaranteed. The return percentage entered in this calculator is only an assumption used to estimate a possible outcome.",
        },
        {
          question: "What is the minimum amount I can enter?",
          answer:
            "You can enter a monthly investment starting from ₹500. The calculator also allows you to adjust the amount using the slider or by typing a value.",
        },
        {
          question: "Can I calculate SIP returns for 20 or 30 years?",
          answer:
            "Yes. You can select an investment period of up to 50 years to explore how different investment durations may affect the estimated future value.",
        },
        {
          question: "Does this calculator include taxes and mutual fund expenses?",
          answer:
            "No. The estimate does not account for capital gains tax, exit loads, expense ratios, inflation or other investment costs. Your actual amount received may be different.",
        },
        {
          question: "What is the difference between invested amount and estimated returns?",
          answer:
            "The invested amount is the total money contributed through your monthly SIP instalments. Estimated returns represent the projected growth above those contributions based on the assumed annual return.",
        },
      ]}
      note="This calculator is for educational and illustrative purposes only. It does not provide investment advice or guarantee mutual fund returns. Consider market risks, taxes and expenses before making investment decisions."
    />
  );
}