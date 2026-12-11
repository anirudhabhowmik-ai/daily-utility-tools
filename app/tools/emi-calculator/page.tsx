
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import EMICalculator from "./EMICalculator";

export const metadata: Metadata = {
  title: "Free EMI Calculator – Calculate Monthly Loan EMI | ToolsAB",
  description:
    "Calculate your monthly loan EMI, total interest and repayment amount instantly. Free online EMI calculator for home, personal, car and other loans.",
  alternates: {
    canonical: "https://toolsab.com/tools/emi-calculator",
  },
};

export default function EMICalculatorPage() {
  return (
    <ToolLandingPage
      toolContent={<EMICalculator />}
      title="Free Online EMI Calculator"
      summary="Calculate your monthly loan instalment using your loan amount, interest rate and repayment period. See your estimated EMI, total interest and total repayment before planning your loan."
      highlights={[
        "Calculate monthly EMI using the standard reducing-balance formula.",
        "View total interest and total repayment.",
        "Choose your loan tenure in years or months.",
        "See the principal and interest breakdown.",
        "Review the first 12 months of your repayment schedule.",
        "Calculate in your browser without creating an account.",
      ]}
      steps={[
        "Enter the amount you want to borrow.",
        "Enter the annual interest rate offered by your lender.",
        "Choose your loan tenure in years or months.",
        "View your estimated monthly EMI and repayment breakdown.",
      ]}
      faqs={[
        {
          question: "What is an EMI?",
          answer:
            "EMI stands for Equated Monthly Instalment. It is the fixed monthly payment a borrower makes to repay a loan over an agreed period. Each payment generally includes both principal and interest.",
        },
        {
          question: "How is EMI calculated?",
          answer:
            "EMI is calculated using the loan principal, monthly interest rate and total number of monthly payments. The standard formula is EMI = P × r × (1 + r)^n ÷ ((1 + r)^n − 1), where P is the principal, r is the monthly interest rate and n is the number of monthly payments.",
        },
        {
          question: "Does a longer loan tenure reduce EMI?",
          answer:
            "Generally, yes. A longer repayment period spreads the loan amount over more monthly instalments, reducing the EMI. However, it usually increases the total interest paid over the life of the loan.",
        },
        {
          question: "Can I use this calculator for a home or car loan?",
          answer:
            "Yes. You can use this calculator for home loans, car loans, personal loans and other loans that use monthly reducing-balance interest calculations.",
        },
        {
          question: "Is the calculated EMI the exact amount my bank will charge?",
          answer:
            "Not necessarily. The result is an estimate based on the figures you enter. Your lender may use different rounding rules or include processing fees, insurance, changing interest rates and other loan-specific terms.",
        },
        {
          question: "Does this EMI calculator include processing fees?",
          answer:
            "No. The calculation covers the loan principal and interest only. Processing fees, insurance and other additional charges are not included.",
        },
      ]}
      note="This calculator provides an estimate for general planning. Confirm the final EMI, interest rate, fees and repayment terms with your lender before taking a loan."
    />
  );
}
