import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageToBase64 from "./ImageToBase64";

export const metadata: Metadata = {
  title: "Image to Base64 Converter | Encode or Decode Image Data URLs | ToolsAB",
  description: "Encode a local image as a Base64 data URL or safely decode supported raster image data URLs up to 25 MB into downloadable files. Process in your browser.",
  alternates: { canonical: "/tools/image-to-base64" },
};

export default function Page() {
  const summary = "Encode images up to 25 MB into Base64 data URLs or decode validated raster data URLs into a preview and downloadable image, all in your browser.";
  return <ToolLandingPage toolContent={<ImageToBase64 />} title="Image to Base64" category="AI & Image Tools" summary={summary}
    highlights={["Encode local images up to 25 MB into complete data URLs.", "Decode validated PNG, JPEG, WebP, GIF, BMP or AVIF data URLs.", "Copy or download encoded text.", "Preview and download decoded image data; SVG active content is excluded."]}
    steps={["Choose Encode image or Decode data URL.", "For encoding, select a file; for decoding, paste a complete image data URL.", "Run the conversion and review the output.", "Copy or download the data URL, or save the decoded image."]}
    faqs={[
      { question: "What is an image data URL?", answer: "It is text that includes an image MIME type and Base64-encoded image bytes, allowing an image to be represented inline in some contexts." },
      { question: "Why is the encoded result so long?", answer: "Base64 represents binary image bytes as text, which is larger than the original bytes. Large images can produce very long data URLs." },
    ]}
    note="Decoding accepts Base64 raster image data URLs only and is limited to 25 MB. Only decode data from sources you trust; very large strings still require substantial browser memory." />;
}
