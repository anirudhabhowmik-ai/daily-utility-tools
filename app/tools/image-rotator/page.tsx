import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageRotator from "./ImageRotator";

export const metadata: Metadata = {
  title: "Image Rotator | Rotate or Flip Photos Online | ToolsAB",
  description: "Live-preview quarter-turn rotations and horizontal or vertical flips, confirm the output dimensions, and export a PNG, JPEG or WebP copy locally.",
  alternates: { canonical: "/tools/image-rotator" },
};

export default function Page() {
  const summary = "Preview quarter-turn rotations and horizontal or vertical flips live, confirm the resulting dimensions, and export a separate PNG, JPEG or WebP image.";
  return <ToolLandingPage toolContent={<ImageRotator />} title="Image Rotator" category="AI & Image Tools" summary={summary}
    highlights={["Rotate left or right in 90-degree steps with an immediate preview.", "Confirm width and height after quarter turns.", "Flip horizontally, vertically, or combine transformations.", "Export a new file without changing the source."]}
    steps={["Select an image file.", "Rotate using the buttons or select an exact quarter-turn angle.", "Apply any flips and review the live transformation preview.", "Export and download the transformed image in your chosen format."]}
    faqs={[
      { question: "Does a quarter-turn change image dimensions?", answer: "Yes. A 90- or 270-degree rotation swaps the output width and height." },
      { question: "Can I rotate and flip at the same time?", answer: "Yes. Select a rotation and enable either or both flip options before applying the transformation." },
    ]}
    note="JPEG exports use a solid white background if the source contains transparency. PNG and WebP can retain transparent areas." />;
}
