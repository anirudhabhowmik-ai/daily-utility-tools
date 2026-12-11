
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import GSTCalculator from "./GSTCalculator";

export const metadata: Metadata = {
  title: "Free GST Calculator – Calculate GST Online in India | ToolsAB",
  description:
    "Calculate GST online in India with this free GST calculator. Add or remove GST, calculate CGST, SGST and IGST, and find the final amount instantly.",
  alternates: {
    canonical: "https://toolsab.com/tools/gst-calculator",
  },
};

export default function GSTCalculatorPage() {
  return (
    <ToolLandingPage
      toolContent={<GSTCalculator />}
      title="Free GST Calculator"
      summary="Calculate Goods and Services Tax (GST) on any amount. Add GST to an original price or remove GST from an inclusive amount, with a clear breakdown of CGST, SGST and IGST."
      highlights={[
        "Calculate GST-inclusive and GST-exclusive amounts.",
        "Calculate CGST and SGST for intra-state transactions.",
        "Calculate IGST for inter-state transactions.",
        "Choose commonly used GST rates.",
        "Copy your complete GST calculation.",
        "Free to use with no registration required.",
      ]}
      steps={[
        "Enter the amount you want to calculate.",
        "Choose Add GST or Remove GST.",
        "Select the applicable GST rate.",
        "Choose intra-state or inter-state transaction.",
        "View the tax breakdown and final amount.",
      ]}
      faqs={[
        {
          question: "What is a GST calculator?",
          answer:
            "A GST calculator helps you calculate the Goods and Services Tax on a product or service. It can calculate the tax amount, original price and final price.",
        },
        {
          question: "How do I calculate GST on an amount?",
          answer:
            "Multiply the original amount by the GST rate and divide by 100. Add the resulting GST amount to the original amount to get the total.",
        },
        {
          question: "What is the difference between CGST and SGST?",
          answer:
            "For an applicable intra-state supply, CGST and SGST are generally charged together. The GST amount is divided equally between the central and state components.",
        },
        {
          question: "What is IGST?",
          answer:
            "IGST is Integrated Goods and Services Tax, generally applicable to inter-state supplies. It is calculated on the taxable value at the applicable integrated GST rate.",
        },
        {
          question: "Can I remove GST from an inclusive price?",
          answer:
            "Yes. Select Remove GST, enter the price that already includes GST, and choose the applicable rate. The calculator estimates the original amount before GST.",
        },
        {
          question: "Does this calculator provide official tax advice?",
          answer:
            "No. It provides mathematical estimates based on the amount and rate you enter. Confirm the applicable GST rate and tax treatment for your specific transaction with the relevant official guidance or a tax professional.",
        },
      ]}
      note="This calculator provides estimates for general informational purposes. Actual GST treatment and applicable rates depend on the goods or services and the transaction. Verify the correct rate before issuing an invoice."
    />
  );
}
