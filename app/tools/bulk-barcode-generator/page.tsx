
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import BulkBarcodeGenerator from "./BulkBarcodeGenerator";

export const metadata: Metadata = {
  title: "Free Bulk Barcode Generator - Create Multiple Barcodes | ToolsAB",
  description:
    "Generate up to 100 barcodes at once. Create Code 128, Code 39, EAN-13, EAN-8, UPC-A and ITF-14 barcodes. Download individual PNG files or a ZIP.",
  alternates: {
    canonical: "/tools/bulk-barcode-generator",
  },
};

export default function BulkBarcodeGeneratorPage() {
  return (
    <ToolLandingPage
      title="Free Bulk Barcode Generator"
      summary="Generate multiple barcodes from a list of product numbers, identifiers, or text values. Choose a barcode format, customize the appearance, preview the results, and download individual PNG images or your complete batch in a ZIP file."
      toolContent={<BulkBarcodeGenerator />}
      highlights={[
        "Generate up to 100 barcodes in one batch.",
        "Create Code 128 and Code 39 barcodes.",
        "Generate EAN-13, EAN-8, UPC-A, and ITF-14 barcodes.",
        "Download individual barcode images as PNG.",
        "Download your complete batch as a ZIP file.",
        "Customize barcode color, background, scale, and height.",
        "Choose whether to display the encoded value.",
        "Generate barcodes directly in your browser.",
      ]}
      steps={[
        "Enter your product codes, numbers, or text values, one per line.",
        "Select the barcode format that matches your data.",
        "Customize the barcode colors, height, and scale.",
        "Select Generate Bulk Barcodes.",
        "Preview the generated barcodes and download individual images or the ZIP archive.",
      ]}
      faqs={[
        {
          question: "What is a bulk barcode generator?",
          answer:
            "A bulk barcode generator creates multiple barcode images from a list of values in one operation. It saves you from entering and generating each barcode separately.",
        },
        {
          question: "How many barcodes can I generate at once?",
          answer:
            "This ToolsAB generator supports up to 100 non-empty entries per batch. You can generate another batch whenever you need more.",
        },
        {
          question: "Which barcode formats are supported?",
          answer:
            "The tool supports Code 128, Code 39, EAN-13, EAN-8, UPC-A, and ITF-14. Choose the format required by your product, inventory, or labeling workflow.",
        },
        {
          question: "Can I generate barcodes from product codes?",
          answer:
            "Yes. Enter one product code or identifier per line. Each valid entry will be converted into an individual barcode.",
        },
        {
          question: "Can I download all generated barcodes together?",
          answer:
            "Yes. Select Download all as ZIP to save all successfully generated barcode images in one compressed archive.",
        },
        {
          question: "Can I download an individual barcode?",
          answer:
            "Yes. Each successfully generated barcode has its own PNG download button.",
        },
        {
          question: "Why did some barcode entries fail?",
          answer:
            "Some barcode formats have specific character and length requirements. For example, EAN-13 and UPC-A use numeric retail codes with check-digit requirements. Check the error displayed for each failed entry and correct the value or choose a suitable format.",
        },
        {
          question: "Are these barcodes suitable for retail products?",
          answer:
            "The generator can create common retail barcode formats, but generating an image does not assign an official product identifier. For retail distribution, use identifiers allocated to your business through the appropriate GS1 organization and verify the barcode against the requirements of your retailer.",
        },
        {
          question: "Are my barcode values uploaded to a server?",
          answer:
            "Barcode generation happens in your browser. This component does not upload the entered values to a ToolsAB server.",
        },
      ]}
      note="A barcode image is not the same as an officially assigned product identifier. Use valid identifiers for retail applications and test printed barcodes with a compatible scanner before using them in production."
    />
  );
}
