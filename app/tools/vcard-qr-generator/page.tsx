
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import VCardQRGenerator from "./VCardQRGenerator";

export const metadata: Metadata = {
  title: "Free vCard QR Code Generator - Create Contact QR Codes | ToolsAB",
  description:
    "Create a vCard QR code with your name, phone number, email, company, and address. Download your digital contact QR code as PNG or SVG.",
  alternates: {
    canonical: "/tools/vcard-qr-generator",
  },
};

export default function VCardQRGeneratorPage() {
  return (
    <ToolLandingPage
      title="Free vCard QR Code Generator"
      summary="Create a digital contact card as a QR code. Add your name, phone number, email, company, website, and address. Download your code and let others scan it to view and save your contact details."
      toolContent={<VCardQRGenerator />}
      highlights={[
        "Create QR codes containing contact information in vCard format.",
        "Add names, phone numbers, email addresses, and company details.",
        "Include a website, postal address, and optional note.",
        "Customize QR code and background colors.",
        "Download your contact QR code as PNG or SVG.",
        "Generate your QR code directly in your browser without an account.",
      ]}
      steps={[
        "Enter at least a first name or last name.",
        "Add the contact details you want to share.",
        "Customize the QR code colors and image size.",
        "Select Generate Contact QR Code.",
        "Download the QR code and test it with a compatible phone.",
      ]}
      faqs={[
        {
          question: "What is a vCard QR code?",
          answer:
            "A vCard QR code contains contact information in a digital business-card format. When scanned by a compatible phone or QR reader, it can display the contact details and offer an option to save them.",
        },
        {
          question: "What information can I include?",
          answer:
            "You can include first name, last name, company, job title, phone number, email, website, street address, city, state or region, postal code, country, and an additional note.",
        },
        {
          question: "Can I save a contact by scanning the QR code?",
          answer:
            "Compatible phones and QR scanner apps can recognize vCard information and may offer an option to add it to your contacts. The exact process depends on the device and scanning application.",
        },
        {
          question: "Can I download my vCard QR code?",
          answer:
            "Yes. You can download the generated QR code as a PNG or SVG image.",
        },
        {
          question: "Does this tool upload my contact information?",
          answer:
            "The QR code is generated in your browser using JavaScript. This component does not send your contact details to a ToolsAB server.",
        },
        {
          question: "Can I print my contact QR code?",
          answer:
            "Yes. Download the PNG or SVG image and add it to a business card, flyer, presentation, or other printed material. Test the printed code before distributing it.",
        },
        {
          question: "Why is my QR code not scanning?",
          answer:
            "Make sure the QR code is large enough, has good contrast, and is not cropped. Try scanning it with a different phone or QR scanner. Very long contact information can also make QR codes harder to scan.",
        },
        {
          question: "Is a vCard QR code safe to share?",
          answer:
            "Only include information you are comfortable sharing. Anyone who scans the code may be able to read the contact details stored in it.",
        },
      ]}
      note="A vCard QR code can contain personal or business contact information. Review the details before downloading or sharing the generated image."
    />
  );
}
