import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import PhotoCollageMaker from "./PhotoCollageMaker";

export const metadata: Metadata = {
  title: "Photo Collage Maker | Create a Grid Collage Online | ToolsAB",
  description: "Arrange 2 to 30 photos in grid, featured, mosaic and other named collage styles. Reorder images, choose fit behavior, gaps and background, then download one exported image.",
  alternates: { canonical: "/tools/photo-collage-maker" },
};

export default function Page() {
  const summary = "Arrange 2 to 30 photos in grid, featured, mosaic, split, editorial, portrait and more named collage compositions. Reorder the queue, set fill or fit behavior, gaps and background, then export the collage.";
  return <ToolLandingPage toolContent={<PhotoCollageMaker />} title="Photo Collage Maker" category="AI & Image Tools" summary={summary}
    highlights={["Combine 2 to 30 selected images and reorder their placement.", "Choose from named layouts including spotlight, magazine, checkerboard and ladder.", "Set cell fit, spacing, canvas background and output quality.", "Export the collage as WebP, JPEG or PNG."]}
    steps={["Select at least two images, up to 30, and reorder the queue if needed.", "Choose a layout, fill-or-fit behavior, gutter and background color.", "Select an output format and adjust quality when available.", "Create the collage, inspect its dimensions and download the result."]}
    faqs={[
      { question: "How are photos fitted into the collage?", answer: "Choose Fill to center-crop into the layout cells or Fit to preserve the entire image with background bars. The featured layout gives the first queued image a larger area." },
      { question: "Can I rearrange the photo order?", answer: "Yes. Use the up and down controls in the queue; the first image is featured in the featured composition." },
    ]}
    note="The collage is created locally in your browser. Very large combined canvases or images may require substantial memory on your device." />;
}
