import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageUpscaler from "./ImageUpscaler";

export const metadata: Metadata = {
  title: "Image Upscaler — AI 2× or Smooth 4× Browser Resize | ToolsAB",
  description: "Upscale a local image with a browser-based Swin2SR AI model or smooth Canvas resizing. AI model download is required on first use; images are not uploaded.",
  alternates: { canonical: "/tools/image-upscaler" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<ImageUpscaler />}
    title="Image Upscaler"
    summary="Enlarge images with an optional Swin2SR super-resolution model that runs in your browser, or use smooth Canvas interpolation for a quick 2×–4× size change. These methods have different limits and are labeled separately."
    highlights={[
      "Choose AI 2× super-resolution or non-AI smooth resizing up to 4×.",
      "Preview and export as PNG, JPEG or WebP with adjustable lossy quality.",
      "Process the selected image locally in the browser.",
      "AI mode downloads model files from a CDN/model host on first use.",
    ]}
    steps={[
      "Choose an image up to 20 MB.",
      "Select AI super-resolution or smooth browser resize.",
      "For smooth resizing, choose a 2×, 3× or 4× scale; AI mode uses its fixed 2× model.",
      "Run the upscaler, review the result and choose PNG, JPEG or WebP for export.",
    ]}
    faqs={[
      { question: "Does smooth resizing add new image detail?", answer: "No. Canvas interpolation enlarges pixels smoothly but cannot recreate information missing from the source. AI mode estimates detail and can make mistakes." },
      { question: "Does AI mode upload my image?", answer: "No. After Transformers.js and the model are downloaded from their hosts, inference runs in a browser worker using your local image." },
      { question: "Why does AI mode take longer the first time?", answer: "The browser must download the model files. Startup and inference speed depend on network, memory, browser support and device performance." },
      { question: "Are there output limits?", answer: "Yes. AI input is capped at a 512-pixel longest edge, and smooth-mode output is limited to about 40 megapixels. Source files are limited to 20 MB." },
    ]}
    note="AI output is an estimate, not a recovery of guaranteed original detail; smooth mode is ordinary interpolation, not AI. AI mode needs first-use network access to fetch the library and model, while processing remains local in a browser worker."
  />;
}
