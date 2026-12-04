
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import QRCodeGenerator from "./QRCodeGenerator";

export const metadata: Metadata = {
  title: "Free QR Code Generator - Create and Download QR Codes | ToolsAB",
  description:
    "Create free QR codes for websites, text, email, phone numbers, SMS and Wi-Fi. Customize colors and size, then download your QR code as a PNG or SVG image.",
  alternates: {
    canonical: "/tools/qr-code-generator",
  },
};

export default function QRCodeGeneratorPage() {
  return (
    <ToolLandingPage
      title="Free Online QR Code Generator"
      summary="Create custom QR codes for websites, plain text, email addresses, phone numbers, SMS messages and Wi-Fi networks. Customize colors, image size, margins and error correction, then download your QR code as a PNG or SVG image. Everything is generated in your browser."
      toolContent={<QRCodeGenerator />}
      highlights={[
        "Create QR codes for websites, text, email, phone numbers, SMS and Wi-Fi networks.",
        "Customize QR code and background colors.",
        "Adjust image size and the quiet zone around the QR pattern.",
        "Choose from four error-correction levels.",
        "Download QR codes as PNG or SVG files.",
        "Generate QR codes locally in your browser without uploading content to ToolsAB.",
      ]}
      steps={[
        "Choose the type of QR code you want to create.",
        "Enter the content, such as a website address, message or Wi-Fi details.",
        "Customize the QR code colors, size, margin and error correction.",
        "Check the generated QR code in the preview.",
        "Download your QR code as a PNG or SVG image.",
      ]}
      faqs={[
        {
          question: "Is this QR code generator free?",
          answer:
            "Yes. You can create and download QR codes using ToolsAB without creating an account.",
        },
        {
          question: "What types of QR codes can I create?",
          answer:
            "You can create QR codes for plain text, website addresses, email, phone numbers, SMS messages and Wi-Fi networks.",
        },
        {
          question: "Can I create a Wi-Fi QR code?",
          answer:
            "Yes. Select Wi-Fi, enter your network name and password, choose the security type and generate the QR code. People with compatible devices can scan it to connect to your network.",
        },
        {
          question: "Can I change the QR code colors?",
          answer:
            "Yes. You can customize the foreground pattern color and background color.",
        },
        {
          question: "Can I download QR codes as SVG?",
          answer:
            "Yes. The generator supports PNG and SVG downloads. SVG is a vector format that can be scaled without the usual pixelation of raster images.",
        },
        {
          question: "What is QR code error correction?",
          answer:
            "Error correction helps a QR code remain readable when some of its pattern is damaged or obscured. Higher correction levels add more recovery information and can make the QR pattern denser.",
        },
        {
          question: "Is my QR code content uploaded?",
          answer:
            "The QR code is generated locally in your browser. This tool does not upload the entered content to the ToolsAB server.",
        },
        {
          question: "Can I use my QR code for business?",
          answer:
            "You can use the downloaded QR image on menus, labels, flyers, packaging and other materials. Test it with different devices before printing or distributing it.",
        },
      ]}
      note="Always test your QR code with a phone or QR scanner before printing or sharing it. Use sufficient contrast between the pattern and background, and leave a clear margin around the code."
    />
  );
}
