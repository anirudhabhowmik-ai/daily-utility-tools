import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageCropper from "./ImageCropper";

export const metadata: Metadata = {
  title: "Free Online Image Cropper | Crop Photos by Pixels | ToolsAB",
  description: "Crop images using pixel coordinates, portrait and landscape aspect presets, quarter-turn rotation and selectable output formats. Process locally in your browser.",
  alternates: { canonical: "/tools/image-cropper" },
};

export default function Page() {
  const summary = "Trim an image by specifying its pixel coordinates and crop dimensions, then optionally rotate the crop and export it as PNG, JPEG or WebP.";
  return <ToolLandingPage toolContent={<ImageCropper />} title="Image Cropper" category="AI & Image Tools" summary={summary}
    highlights={["Set a precise crop rectangle from the image's top-left origin.", "Choose square, classic, widescreen, photo or portrait aspect presets.", "Rotate the crop by quarter-turns before export.", "Preview and export a separate PNG, JPEG or WebP copy."]}
    steps={["Select the source image.", "Choose an aspect ratio and enter the crop origin and dimensions.", "Set an optional 90°, 180° or 270° rotation and output format.", "Create the crop, inspect it and download the result."]}
    faqs={[
      { question: "What happens if the crop extends past the image?", answer: "The crop is clamped to the image boundaries, so the exported selection remains within the source." },
      { question: "Can I drag the crop area on the preview?", answer: "This version uses numeric pixel coordinates rather than a draggable selection. The source preview helps confirm the image while you enter the crop bounds." },
    ]}
    note="Crop coordinates are measured on the unrotated source. A quarter-turn swaps output width and height; JPEG fills transparent areas with white." />;
}
