
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import BulkQRCodeGenerator from "./BulkQRCodeGenerator";

export const metadata: Metadata = {
  title: "Bulk QR Code Generator - Create Multiple QR Codes Free | ToolsAB",
  description:
    "Generate up to 100 QR codes at once from a list of text or URLs. Preview individual QR codes and download PNG images or a ZIP file for free.",
  alternates: {
    canonical: "/tools/bulk-qr-code-generator",
  },
};

export default function BulkQRCodeGeneratorPage() {
  return (
    <ToolLandingPage
      title="Free Bulk QR Code Generator"
      summary="Create multiple QR codes in one batch using a list of text entries or URLs. Customize the appearance, preview each generated code, download individual PNG files, or save the entire batch in one ZIP file."
      toolContent={<BulkQRCodeGenerator />}
      highlights={[
        "Generate up to 100 QR codes in one batch.",
        "Create QR codes from text and URLs.",
        "Download individual QR codes as PNG images.",
        "Download all generated QR codes in one ZIP file.",
        "Customize QR code and background colors.",
        "Adjust image size, margin, and error correction.",
        "Generate QR codes directly in your browser.",
        "No account or registration required.",
      ]}
      steps={[
        "Paste your text entries or URLs into the input box, with one entry per line.",
        "Choose your preferred QR code colors and image settings.",
        "Select Generate Bulk QR Codes.",
        "Preview the generated QR codes in the results section.",
        "Download individual PNG files or download the complete batch as a ZIP.",
      ]}
      faqs={[
        {
          question: "What is a bulk QR code generator?",
          answer:
            "A bulk QR code generator creates multiple individual QR codes from a list of text entries or URLs. Instead of creating each code separately, you can generate an entire batch in one operation.",
        },
        {
          question: "How many QR codes can I generate at once?",
          answer:
            "This ToolsAB generator supports up to 100 non-empty entries in one batch. You can run another batch after completing the current one.",
        },
        {
          question: "Can I generate QR codes from URLs?",
          answer:
            "Yes. Paste one URL per line. Each URL will be encoded into its own QR code. The generator encodes the content you provide and does not automatically modify it.",
        },
        {
          question: "Can I generate QR codes from plain text?",
          answer:
            "Yes. You can enter plain text, website addresses, contact information, or other text content. Each non-empty line becomes a separate QR code.",
        },
        {
          question: "How can I download all QR codes together?",
          answer:
            "After generating your batch, select Download all as ZIP. The ZIP archive contains a separate PNG image for each QR code.",
        },
        {
          question: "Can I download an individual QR code?",
          answer:
            "Yes. Each generated QR code has its own Download PNG button, so you can save only the codes you need.",
        },
        {
          question: "Are the generated QR codes permanent?",
          answer:
            "The QR codes are static and encode the content you entered. They do not depend on a ToolsAB redirect service. If a QR code contains a URL, the destination website must still exist and remain accessible.",
        },
        {
          question: "Is my content uploaded to a server?",
          answer:
            "QR code generation takes place in your browser. This component does not upload the entered content to a ToolsAB server.",
        },
        {
          question: "Can I customize QR code colors?",
          answer:
            "Yes. You can choose the foreground and background colors, image size, margin, and error correction level. Use strong contrast and test your QR codes before printing or distributing them.",
        },
      ]}
      note="Each QR code is a static code containing the exact text or URL entered for its line. Use a readable size and sufficient contrast, and test the downloaded images before printing them."
    />
  );
}
