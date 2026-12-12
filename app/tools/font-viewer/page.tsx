
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import FontViewer from "./FontViewer";

export const metadata: Metadata = {
  title: "Free Font Viewer Online – Preview TTF, OTF, WOFF Fonts | ToolsAB",
  description:
    "Preview fonts online for free. Upload TTF, OTF, WOFF or WOFF2 files, test different text, adjust font sizes and compare typography directly in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/font-viewer",
  },
};

export default function FontViewerPage() {
  return (
    <ToolLandingPage
      toolContent={<FontViewer />}
      title="Free Online Font Viewer"
      summary="Preview and test your font files directly in your browser. Upload TTF, OTF, WOFF or WOFF2 fonts, experiment with text, change font sizes and explore how different typography looks before using it in your designs."
      highlights={[
        "Preview TTF, OTF, WOFF and WOFF2 font files.",
        "Upload and manage multiple fonts in one workspace.",
        "Customize preview text, font size and font weight.",
        "Switch between light, dark and cream backgrounds.",
        "Test uppercase letters, lowercase letters and numbers.",
        "Process fonts locally without uploading them to a server.",
      ]}
      steps={[
        "Upload one or more font files from your device.",
        "Select a font from your font library.",
        "Enter your own text in the live preview area.",
        "Adjust font size, weight and background.",
        "Remove fonts or upload another collection whenever needed.",
      ]}
      faqs={[
        {
          question: "What font formats does this font viewer support?",
          answer:
            "The tool supports TTF, OTF, WOFF and WOFF2 font files, provided your browser can load the selected font.",
        },
        {
          question: "Can I preview multiple fonts?",
          answer:
            "Yes. You can upload multiple font files and select each one from your font library to preview its appearance.",
        },
        {
          question: "Are my font files uploaded to a server?",
          answer:
            "No. The font files are read and loaded locally in your browser using the FontFace API. They are not sent to a ToolsAB server.",
        },
        {
          question: "Can I change the font size?",
          answer:
            "Yes. Use the font-size slider to adjust the preview from 12px to 100px.",
        },
        {
          question: "Does this tool identify the original font family name?",
          answer:
            "This viewer loads the selected font for preview using a temporary browser font-family name. It displays the uploaded filename, not necessarily the font's internal family name.",
        },
        {
          question: "Can I use this tool on mobile?",
          answer:
            "Yes, on supported mobile browsers. Selecting and loading font files may be easier on a desktop device.",
        },
      ]}
      note="Font previews depend on browser font support. This tool previews uploaded fonts but does not edit font files or provide font licensing rights. Make sure you have permission to use any font you upload."
    />
  );
}
