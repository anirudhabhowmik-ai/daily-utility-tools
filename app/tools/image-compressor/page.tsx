import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageCompressor from "./ImageCompressor";

export const metadata: Metadata = {
  title: "Free Image Compressor | Reduce Image File Size Online | ToolsAB",
  description: "Compress up to 10 images to PNG, JPEG or WebP in your browser. Apply shared dimension and quality settings, set best-effort per-image target sizes, and review each result.",
  alternates: { canonical: "/tools/image-compressor" },
};

export default function Page() {
  const summary = "Compress up to 10 images with one shared output format and dimension profile. For JPEG and WebP, optionally set a per-image target size that guides quality selection.";
  return <ToolLandingPage toolContent={<ImageCompressor />} title="Image Compressor" category="AI & Image Tools" summary={summary}
    highlights={["Queue up to 10 images for a consistent compression pass.", "Set a maximum image edge and choose PNG, JPEG or WebP.", "Use per-image target sizes for best-effort JPEG/WebP quality search.", "Compare each output's dimensions and file size before downloading."]}
    steps={["Select up to 10 supported images.", "Set the maximum edge, format and quality ceiling.", "Optionally enter a target size in kilobytes for each lossy output.", "Compress the queue, review per-image results and download successful copies."]}
    faqs={[
      { question: "Will the result always meet my target size?", answer: "No. The compressor makes several quality adjustments, but complex images may remain above the requested size. The result message explains when that happens." },
      { question: "Does compressing replace my original?", answer: "No. Each result is a separate file in the selected output format; the local source files are left unchanged." },
    ]}
    note="WebP is a lossy format for this workflow. Lower quality or smaller dimensions can reduce detail, so review the preview before using the exported copy." />;
}
