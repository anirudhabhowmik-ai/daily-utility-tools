import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import QRScanner from "./QRCodeScanner";

export const metadata: Metadata = {
  title: "Free QR Code Scanner Online – Scan QR Codes | ToolsAB",
  description:
    "Scan QR codes online using your camera or an uploaded image. Decode website links, text, contact details and more. Free browser-based QR code scanner.",
  alternates: {
    canonical: "/tools/qr-code-scanner",
  },
};

export default function QRCodeScannerPage() {
  return (
    <ToolLandingPage
      title="QR Code Scanner"
      summary="Scan QR codes online using your device camera or an uploaded image. Instantly decode website links, plain text, contact information and other QR code data without uploading images to a server."
      toolContent={<QRScanner />}
      highlights={[
        "Scan QR codes using a live camera",
        "Upload QR code images from your device",
        "Decode URLs, text, Wi-Fi details and contact information",
        "Copy or download decoded results",
        "Save recent scans in your browser",
        "No account, backend or API required",
      ]}
      steps={[
        "Choose Live Camera or Upload Image.",
        "Allow camera access or select an image containing a QR code.",
        "Wait for the scanner to decode the QR code.",
        "Copy, download or review the decoded result.",
      ]}
      faqs={[
        {
          question: "How do I scan a QR code online?",
          answer:
            "Open the QR Code Scanner, select Live Camera and allow camera access. Position the QR code inside the camera view. The scanner will decode it automatically. You can also select Upload Image to scan a saved QR code picture.",
        },
        {
          question: "Can I scan a QR code from an image?",
          answer:
            "Yes. Select Upload Image and choose an image containing a QR code. The scanner supports common image formats such as PNG, JPG, JPEG, WebP, GIF and BMP.",
        },
        {
          question: "Does this QR code scanner require an app?",
          answer:
            "No. You can use the scanner directly in a supported web browser on a computer, tablet or smartphone.",
        },
        {
          question: "Are my QR code images uploaded to a server?",
          answer:
            "No. QR decoding takes place in your browser. The selected image is processed locally by the browser-based scanning library.",
        },
        {
          question: "Why is my camera not working?",
          answer:
            "Check that your browser supports camera access and that you have granted permission. Camera access generally requires HTTPS on a deployed website. You can also use the image upload option.",
        },
        {
          question: "Can a QR code contain a dangerous link?",
          answer:
            "Yes. QR codes can contain links to phishing or harmful websites. Always check the decoded address and make sure you trust the destination before opening it.",
        },
        {
          question: "Is this QR code scanner free?",
          answer:
            "Yes. The scanner is free to use and does not require an account or subscription.",
        },
      ]}
      note="QR code scanning is performed locally in your browser. Always verify decoded website addresses before visiting them."
    />
  );
}