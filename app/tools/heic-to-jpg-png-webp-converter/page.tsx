
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import HEICToJPGConverter from "./HEICToJPGPNGWEBPConverter";

export const metadata: Metadata = {
  title: "HEIC to JPG, PNG & WebP Converter Online | ToolsAB",
  description:
    "Convert HEIC and HEIF images to JPG, PNG or WebP online for free. Choose your output format, adjust image quality, convert multiple photos and download them privately in your browser.",
  alternates: {
    canonical: "/tools/heic-to-jpg-converter",
  },
};

export default function HEICToJPGConverterPage() {
  return (
    <ToolLandingPage
      title="HEIC to JPG, PNG & WebP Converter"
      summary="Convert HEIC and HEIF photos into JPG, PNG or WebP formats. Choose the image format that works best for your needs, adjust output quality, convert multiple images and download your converted photos. Everything is processed locally in your browser."
      toolContent={<HEICToJPGConverter />}
      highlights={[
        "Convert HEIC and HEIF images to JPG format",
        "Convert HEIC photos to PNG format",
        "Convert HEIC images to modern WebP format",
        "Choose your preferred output image format",
        "Adjust image quality where supported",
        "Convert multiple images in one session",
        "Preview converted images before downloading",
        "Download individual images or multiple files as a ZIP",
        "No account or server upload required",
      ]}
      steps={[
        "Select one or more HEIC or HEIF images from your device.",
        "Choose your preferred output format: JPG, PNG or WebP.",
        "Adjust the image quality if the converter provides that option.",
        "Click the convert button and wait for browser processing to finish.",
        "Preview your converted images and download them individually or together as a ZIP file.",
      ]}
      faqs={[
        {
          question: "What image formats can I convert?",
          answer:
            "This tool converts HEIC and HEIF images into JPG, PNG and WebP formats. Select your preferred output format before starting the conversion.",
        },
        {
          question: "What is the difference between JPG, PNG and WebP?",
          answer:
            "JPG is widely supported and commonly used for photographs. PNG supports transparency and is useful for graphics and images that need lossless compression. WebP is a modern image format that can provide smaller files while maintaining good visual quality.",
        },
        {
          question: "When should I convert HEIC to JPG?",
          answer:
            "Choose JPG when you need a widely compatible image format for websites, documents, sharing and applications that do not support HEIC files.",
        },
        {
          question: "When should I convert HEIC to PNG?",
          answer:
            "Choose PNG when you need a lossless output format or want to preserve image transparency where it is present in the source and supported by the conversion process.",
        },
        {
          question: "When should I convert HEIC to WebP?",
          answer:
            "Choose WebP when you want a modern image format that is often suitable for websites and can reduce file sizes while maintaining good image quality.",
        },
        {
          question: "Can I convert multiple HEIC images at once?",
          answer:
            "Yes. You can select multiple HEIC or HEIF images and convert them in one session. Download converted images individually or use the ZIP download option if available.",
        },
        {
          question: "Can I adjust the output image quality?",
          answer:
            "If the selected output format supports a quality setting in the converter, you can adjust it before conversion. Higher quality settings may produce larger files.",
        },
        {
          question: "Are my images uploaded to a server?",
          answer:
            "No. Image conversion is performed locally in your browser. Your selected photos are not uploaded to the ToolsAB server by this tool.",
        },
        {
          question: "Why did my HEIC image fail to convert?",
          answer:
            "Some HEIC and HEIF files use encoding variations that browser conversion libraries may not support. Very large images can also require substantial device memory. Try another image or a modern browser if conversion fails.",
        },
      ]}
      note="Conversion happens locally in your browser. Supported input encodings, processing speed and output quality can vary depending on your browser, device and source images."
    />
  );
}
