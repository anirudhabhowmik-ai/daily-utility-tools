import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageConverter from "./ImageConverter";

export const metadata: Metadata = {
  title: "Free Image Converter | Convert PNG, JPEG and WebP | ToolsAB",
  description: "Batch-convert up to 10 images to PNG, JPEG or WebP in your browser. Set a maximum output dimension and lossy quality, then review each file.",
  alternates: { canonical: "/tools/image-converter" },
};

export default function Page() {
  const summary = "Convert up to 10 browser-supported images to PNG, JPEG or WebP using one shared maximum-dimension and quality profile, then review and download each result.";
  return <ToolLandingPage toolContent={<ImageConverter />} title="Image Converter" category="AI & Image Tools" summary={summary}
    highlights={["Queue up to 10 images for a consistent batch conversion.", "Preserve each image's aspect ratio while limiting its longest edge.", "Adjust quality for JPEG and WebP.", "Review per-file dimensions and output size before downloading."]}
    steps={["Select up to 10 images.", "Choose an output format and maximum longest-edge size.", "Adjust quality if the selected format supports it.", "Convert the queue, inspect each preview and download successful files individually."]}
    faqs={[
      { question: "Which formats are supported?", answer: "The converter exports PNG, JPEG and WebP. Import formats depend on the image decoding support in your browser." },
      { question: "Why does JPEG lose transparent areas?", answer: "JPEG does not support transparency. Transparent source areas are filled with white when exporting as JPEG." },
    ]}
    note="Some source formats, such as HEIC, may not be readable by every browser. Use a compatible source image or a dedicated HEIC converter if decoding is unavailable." />;
}
