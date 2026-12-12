
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageMetadataRemover from "./ImageMetadataRemover";

export const metadata: Metadata = {
  title: "Free Image Metadata Remover Online – Remove EXIF & GPS Data | ToolsAB",
  description:
    "Remove embedded image metadata, including EXIF and GPS information, by creating a clean image copy in your browser. Free, private and easy to use.",
  alternates: {
    canonical: "https://toolsab.com/tools/image-metadata-remover",
  },
};

export default function ImageMetadataRemoverPage() {
  return (
    <ToolLandingPage
      toolContent={<ImageMetadataRemover />}
      title="Free Image Metadata Remover"
      summary="Create a clean copy of an image without carrying over its original embedded metadata. Process images directly in your browser without uploading them to a server."
      highlights={[
        "Remove embedded EXIF and GPS metadata from the exported image",
        "Convert images to PNG, JPG or WebP",
        "Choose image quality for JPG and WebP exports",
        "Preview the original and cleaned image",
        "No account, installation or server upload required",
        "Free browser-based image processing",
      ]}
      steps={[
        "Upload an image from your device.",
        "Choose PNG, JPG or WebP as the output format.",
        "Adjust image quality when using JPG or WebP.",
        "Select Remove Metadata to create a clean copy.",
        "Preview and download the processed image.",
      ]}
      faqs={[
        {
          question: "What image metadata does this tool remove?",
          answer:
            "The tool re-encodes the image through the browser Canvas API instead of copying the original file. This prevents the original embedded EXIF, GPS, camera and similar metadata from being carried into the exported raster image.",
        },
        {
          question: "Does this tool upload my image?",
          answer:
            "No. Image decoding and re-encoding happen locally in your browser. The image is not uploaded to the ToolsAB server.",
        },
        {
          question: "Will removing metadata reduce image quality?",
          answer:
            "PNG export is lossless for the decoded image. JPG and WebP use a quality setting, so some compression may occur. The exported image may also have a different file size from the original.",
        },
        {
          question: "Can I remove metadata from animated GIFs?",
          answer:
            "This tool uses the browser Canvas API, which exports a still image rather than preserving GIF animation. The output will not retain the original animation.",
        },
        {
          question: "Does the tool preserve the original image?",
          answer:
            "Yes. The original file on your device is not changed. The tool creates a separate processed copy for you to download.",
        },
        {
          question: "Does it support every image format?",
          answer:
            "The browser must be able to decode the uploaded image. Common formats such as JPEG, PNG and WebP are generally supported. HEIC and some other formats may not work in every browser.",
        },
      ]}
      note="Re-encoding removes the original file's embedded metadata from the exported image, but it does not guarantee anonymity. Visible details in the image, such as faces, signs, locations and other identifying content, may still reveal information."
    />
  );
}
