
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import WillItFit from "./WillItFit";

export const metadata: Metadata = {
  title: "Will It Fit Calculator - Furniture & Space Measurement Tool | ToolsAB",
  description:
    "Use the free Will It Fit Calculator to check whether furniture, appliances and other items fit through doorways, into rooms, elevators and storage spaces. Compare dimensions in cm, mm, inches or feet.",
  alternates: {
    canonical: "/tools/will-it-fit",
  },
  openGraph: {
    title: "Will It Fit Calculator - Check Furniture Dimensions",
    description:
      "Check whether your sofa, refrigerator, bed or other item fits inside an available space with this free dimension calculator.",
    url: "/tools/will-it-fit",
    siteName: "ToolsAB",
    type: "website",
  },
};

export default function WillItFitPage() {
  return (
    <ToolLandingPage
      toolContent={<WillItFit />}
      title="Will It Fit Calculator – Furniture & Space Measurement Tool"
      summary="Planning to move a sofa, buy a refrigerator, install a washing machine or bring furniture into a new room? Use this free Will It Fit Calculator to compare the dimensions of an item with the available space. Enter the width, height and depth of both, choose your preferred measurement unit and check all six straight rectangular orientations. You can also add extra clearance to allow some breathing room."
      highlights={[
        "Check whether furniture and appliances fit into a measured space.",
        "Compare width, height and depth of an item and available space.",
        "Check six possible straight rectangular orientations.",
        "Supports centimeters, millimeters, inches and feet.",
        "Add extra clearance for easier movement and installation.",
        "Includes quick example dimensions for common household items.",
        "Works directly in your browser without an API or account.",
        "Free to use on desktop, tablet and mobile devices.",
      ]}
      steps={[
        "Choose your measurement unit: centimeters, millimeters, inches or feet.",
        "Enter the width, height and depth of the item you want to move.",
        "Optionally select a quick preset such as sofa, refrigerator, washing machine or bed frame.",
        "Enter the usable width, height and depth of the doorway, room, elevator or storage space.",
        "Choose how much extra clearance you want on each side.",
        "Click Check If It Fits to see whether a straight rectangular orientation is possible.",
        "Review the recommended orientation and remaining space, or adjust your measurements and try again.",
      ]}
      faqs={[
        {
          question: "What is the Will It Fit Calculator?",
          answer:
            "It is a free online dimension comparison tool. Enter the dimensions of an item and the available space to check whether the item can fit in one of six straight rectangular orientations.",
        },
        {
          question: "Can I check whether my sofa fits through a doorway?",
          answer:
            "Yes. Enter the sofa's width, height and depth, then enter the usable doorway dimensions. The calculator checks six straight rectangular orientations. It does not calculate diagonal tilting, turning around corners or flexible movement, so a real-world move may require additional planning.",
        },
        {
          question: "Can I check whether a refrigerator fits in an elevator?",
          answer:
            "Yes. Enter the refrigerator's external dimensions and the elevator's usable internal dimensions. Remember to account for handles, packaging, door openings and any other obstructions.",
        },
        {
          question: "Which measurement units are supported?",
          answer:
            "The calculator supports centimeters (cm), millimeters (mm), inches (in) and feet (ft). You can change the unit, and entered dimensions are converted automatically.",
        },
        {
          question: "Why does the calculator check different orientations?",
          answer:
            "An item may fit when turned onto another side. The calculator checks all six possible arrangements of its width, height and depth against the available space.",
        },
        {
          question: "What does extra clearance mean?",
          answer:
            "Extra clearance is additional space required on both sides of each dimension. For example, choosing 1 cm clearance means the item must have an additional 2 cm in each available dimension.",
        },
        {
          question: "Does a result saying it fits guarantee that I can move the item?",
          answer:
            "No. The result confirms only that the rectangular dimensions fit in a straight orientation. It does not account for diagonal angles, turning corners, stairs, slopes, door hinges, handles, packaging, people carrying the item or obstacles along the route. Measure the complete route before moving anything.",
        },
        {
          question: "Does this calculator need an API or account?",
          answer:
            "No. The calculations run directly in your browser. No API, registration or account is required.",
        },
        {
          question: "Is the Will It Fit Calculator free?",
          answer:
            "Yes. You can use the calculator for free to compare item and space dimensions.",
        },
      ]}
      note="The calculator checks rectangular dimensions in six straight orientations. It does not simulate diagonal movement, tilting, turning corners or the full route through a property. Measurements should include handles, packaging and other protruding parts. Always verify the complete route before moving or purchasing an item."
    />
  );
}
