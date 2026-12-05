import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageResizer from "./ImageResizer";

export const metadata: Metadata = {
  title: "Free Online Image Resizer | Change Image Dimensions | ToolsAB",
  description: "Resize up to 10 images in your browser with aspect-ratio lock, quick size presets, selectable PNG/JPEG/WebP output and individual previews.",
  alternates: { canonical: "/tools/image-resizer" },
};

export default function Page() {
  const summary = "Resize up to 10 images in one browser session. Set a shared width-by-height target, fit each image inside it while preserving proportions, or disable the lock to use exact dimensions.";
  return <ToolLandingPage toolContent={<ImageResizer />} title="Image Resizer" category="AI & Image Tools" summary={summary}
    highlights={["Queue up to 10 images and resize them with one shared profile.", "Use original, half-size, quarter-size or 1920-pixel quick presets.", "Fit each source inside a target box without distortion, or use exact dimensions.", "Choose PNG, JPEG or WebP and download each previewed result."]}
    steps={["Select up to 10 images from your device.", "Choose a quick preset or set a target width and height.", "Keep the aspect lock on to fit every source proportionally inside the target box.", "Resize the queue, review individual output dimensions and download each copy."]}
    faqs={[
      { question: "Can I resize a batch without stretching the images?", answer: "Yes. With the aspect-ratio option checked, each file is proportionally fit inside the shared width-by-height target box. Different source ratios can produce different output dimensions." },
      { question: "Which formats can I export?", answer: "Choose PNG, JPEG or WebP. Your browser must be able to decode the source image." },
    ]}
    note="Output dimensions are limited to 12,000 pixels per side and 60 million pixels total to help protect browser memory. Resizing does not add detail to a small source image." />;
}
