
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import PVCPanelCalculator from "./PVCPanelCalculator";

export const metadata: Metadata = {
  title: "PVC Panel Calculator – Calculate Ceiling & Wall Panels | ToolsAB",
  description:
    "Free PVC panel calculator to estimate how many PVC panels you need for ceilings and walls. Calculate room area, wall coverage, wastage and estimated material costs.",
  alternates: {
    canonical: "/tools/pvc-panel-calculator",
  },
  openGraph: {
    title: "PVC Panel Calculator | ToolsAB",
    description:
      "Calculate PVC ceiling and wall panel quantities, wastage and material costs with this free online calculator.",
    url: "/tools/pvc-panel-calculator",
    siteName: "ToolsAB",
    type: "website",
  },
};

export default function PVCPanelCalculatorPage() {
  return (
    <ToolLandingPage
      toolContent={<PVCPanelCalculator />}
      title="PVC Panel Calculator"
      summary="Planning to install PVC panels on your ceiling or walls? Use this free PVC panel calculator to estimate the number of panels required based on your room dimensions and panel size. Calculate material coverage, add a wastage allowance, and estimate the panel cost before purchasing materials."
      highlights={[
        "Calculate PVC panels for ceilings and multiple walls.",
        "Enter room and panel dimensions in feet or meters.",
        "Add multiple walls with different measurements.",
        "Deduct the combined area of doors and windows from each wall.",
        "Include a customizable wastage allowance for cutting and installation.",
        "Estimate material cost using your price per panel.",
        "Print or save your material estimate.",
        "Use the calculator directly in your browser without registration.",
      ]}
      steps={[
        "Choose whether you want to calculate ceiling or wall panels.",
        "Select feet or meters as your preferred measurement unit.",
        "Enter your room dimensions or add each wall separately.",
        "Enter the length and width of one PVC panel.",
        "For wall calculations, enter the combined door and window opening area for each wall.",
        "Set your wastage percentage and enter the price of one panel.",
        "Select Calculate panels to view the estimated quantity and material cost.",
        "Print or save the estimate for reference when purchasing materials.",
      ]}
      faqs={[
        {
          question: "How do I calculate how many PVC panels I need?",
          answer:
            "Calculate the total area of the ceiling or walls, then divide it by the coverage area of one panel. Round the result up to the next whole panel and add extra material for cutting and wastage.",
        },
        {
          question: "Can I calculate PVC ceiling panels?",
          answer:
            "Yes. Select Ceiling, enter the room length and width, and provide the dimensions of one PVC panel. The calculator estimates the number of panels based on the total ceiling area.",
        },
        {
          question: "Can I calculate panels for multiple walls?",
          answer:
            "Yes. Select Walls and add each wall separately. Enter its width, height and the combined area of any door or window openings.",
        },
        {
          question: "Can I use meters instead of feet?",
          answer:
            "Yes. Switch between feet and meters using the unit selector. Keep all room and panel measurements in the selected unit.",
        },
        {
          question: "Why should I add a wastage percentage?",
          answer:
            "Some panels may need cutting around corners, doors, windows and edges. A wastage allowance provides extra material for these cuts. The actual amount depends on the room layout and installation method.",
        },
        {
          question: "Does the calculator include installation costs?",
          answer:
            "No. The estimated cost is for PVC panels only. Labour, framing, adhesive, screws, trims, transportation and other accessories are not included.",
        },
        {
          question: "Is the result an exact installation quantity?",
          answer:
            "No. This calculator estimates quantity using total area divided by panel coverage. It does not create an optimized cutting plan or account for every joint and offcut. Confirm the final quantity with your installer or supplier.",
        },
        {
          question: "Is this PVC panel calculator free?",
          answer:
            "Yes. You can use the calculator free in your browser without creating an account.",
        },
      ]}
      note="This calculator provides an approximate material estimate, not a professional installation or cutting plan. Always check the effective coverage width, dimensions and installation instructions provided by your PVC panel manufacturer."
    />
  );
}
