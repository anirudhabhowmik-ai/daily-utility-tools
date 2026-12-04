
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import BarcodeGenerator from "./BarcodeGenerator";

export const metadata: Metadata = {
  title: "Free Barcode Generator - Create and Download Barcodes | ToolsAB",
  description:
    "Create customized barcodes online with the free ToolsAB Barcode Generator. Choose from popular barcode formats, customize colors and size, and download PNG or SVG files.",
  alternates: {
    canonical: "/tools/barcode-generator",
  },
};

export default function BarcodeGeneratorPage() {
  return (
    <ToolLandingPage
      title="Free Online Barcode Generator"
      summary="Create and customize barcodes online using different barcode formats. Enter your content, choose a barcode type, adjust the appearance, and download your result as a PNG or SVG image. Barcode generation runs locally in your browser."
      toolContent={<BarcodeGenerator />}
      highlights={[
        "Generate barcodes in popular formats, including Code 128, Code 39, EAN, UPC, ITF-14, Codabar, GS1-128 and ISBN.",
        "Customize barcode, background and text colors.",
        "Adjust the barcode height and resolution scale.",
        "Choose whether the encoded text appears below the barcode.",
        "Download your barcode as a PNG or SVG image.",
        "Generate barcodes in your browser without uploading the entered content to ToolsAB.",
      ]}
      steps={[
        "Choose the barcode format you want to use.",
        "Enter the text or numeric content for your barcode.",
        "Customize the colors, height, resolution and text display.",
        "Review the generated barcode in the preview area.",
        "Download the result as a PNG or SVG file.",
      ]}
      faqs={[
        {
          question: "Is this barcode generator free?",
          answer:
            "Yes. You can use the ToolsAB Barcode Generator to create and download barcodes without creating an account.",
        },
        {
          question: "Which barcode formats are available?",
          answer:
            "The generator includes Code 128, Code 39, EAN-13, EAN-8, UPC-A, UPC-E, ITF-14, Codabar, GS1-128 and ISBN.",
        },
        {
          question: "Can I download my barcode?",
          answer:
            "Yes. You can export your generated barcode as a PNG image or an SVG vector file.",
        },
        {
          question: "Can I change the barcode colors?",
          answer:
            "Yes. You can customize the bar color, background color and human-readable text color.",
        },
        {
          question: "Can I change the barcode size?",
          answer:
            "You can adjust the resolution scale and bar height before exporting your barcode.",
        },
        {
          question: "Is my barcode content uploaded?",
          answer:
            "Barcode rendering is performed in your browser. This tool does not upload the entered barcode content to the ToolsAB server.",
        },
        {
          question: "Can I use a generated barcode on a product?",
          answer:
            "You can use the generator to create barcode artwork, but generating an image does not provide an officially assigned product identifier. For retail products, obtain a valid identifier from the appropriate standards organization or authorized source.",
        },
        {
          question: "Will every generated barcode scan correctly?",
          answer:
            "Not necessarily. Scanning depends on valid encoded data, barcode dimensions, print quality, contrast and scanner compatibility. Test the exported barcode with the intended scanner before using it operationally.",
        },
      ]}
      note="A barcode image is not the same as an officially assigned product number. For retail and supply-chain use, make sure you have the correct identifier and follow the requirements of the organization or system that will scan it."
    />
  );
}
