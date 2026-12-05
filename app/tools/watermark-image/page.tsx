import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import WatermarkImage from "./WatermarkImage";

export const metadata: Metadata = {
  title: "Add a Watermark to an Image | Free Online Text Watermark Tool | ToolsAB",
  description: "Live-preview a text watermark with adjustable position, inset, color, size, opacity and tiling, then export a new image copy in your browser.",
  alternates: { canonical: "/tools/watermark-image" },
};

export default function Page() {
  const summary = "Preview a custom text watermark while adjusting position, color, font size, opacity, inset and tile spacing, then export a separate image copy.";
  return <ToolLandingPage toolContent={<WatermarkImage />} title="Watermark Image" category="AI & Image Tools" summary={summary}
    highlights={["Enter custom watermark text up to 100 characters and preview live.", "Place a single mark in a corner or center with an adjustable inset.", "Adjust color, font size and opacity.", "Tile the text across the image or export one positioned watermark."]}
    steps={["Select the image to mark.", "Set watermark text, color, size and opacity.", "Choose a placement and inset, or enable tiled mode.", "Export the marked copy, review it and download it."]}
    faqs={[
      { question: "Can I choose where the watermark appears?", answer: "Yes. Choose one of the four corners or the center and adjust its inset. Tiled mode repeats the text across the image instead." },
      { question: "Does the tool remove an existing watermark?", answer: "No. It adds a text overlay to a new copy and does not remove existing marks." },
    ]}
    note="A watermark is drawn into the exported pixels and cannot be moved after export. Keep an unmarked original if you may want to change placement later." />;
}
