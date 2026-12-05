
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import BarcodeScanner from "./BarcodeScanner";

export const metadata: Metadata = {
  title: "Free Barcode Scanner Online – Scan Barcodes | ToolsAB",
  description:
    "Scan product barcodes and QR codes online using your camera or an uploaded image. Decode barcode data directly in your browser with this free barcode scanner.",
  alternates: {
    canonical: "/tools/barcode-scanner",
  },
};

export default function BarcodeScannerPage() {
  return (
    <ToolLandingPage
      title="Barcode Scanner"
      summary="Scan product barcodes and QR codes online using your device camera or an uploaded image. Decode barcode information, identify barcode formats and copy or download scan results without uploading images to a server."
      toolContent={<BarcodeScanner />}
      highlights={[
        "Scan barcodes using your device camera",
        "Upload barcode images for decoding",
        "Read common 1D and 2D barcode formats",
        "Identify the detected barcode format",
        "Copy and download decoded information",
        "Save recent scans in your browser",
        "No account, backend or API required",
      ]}
      steps={[
        "Choose Live Camera or Upload Image.",
        "Allow camera access or select an image containing a barcode.",
        "Wait for the scanner to decode the barcode.",
        "View the detected format and decoded content.",
        "Copy or download the scan result.",
      ]}
      faqs={[
        {
          question: "How do I scan a barcode online?",
          answer:
            "Open the Barcode Scanner and select Live Camera. Allow camera access and position the barcode inside the camera view. You can also select Upload Image to scan a barcode saved on your device.",
        },
        {
          question: "Can I scan a barcode from an image?",
          answer:
            "Yes. Select Upload Image and choose an image containing a barcode. The scanner supports common image formats including PNG, JPG, JPEG, WebP, GIF and BMP.",
        },
        {
          question: "Which barcode formats can this scanner read?",
          answer:
            "The scanner uses ZXing's multi-format browser reader, which supports common formats including Code 128, Code 39, Code 93, Codabar, EAN-8, EAN-13, UPC-A, UPC-E, ITF, QR Code, Data Matrix, PDF417 and Aztec. Actual results depend on image quality and browser/device performance.",
        },
        {
          question: "Can I scan product barcodes?",
          answer:
            "Yes. You can scan supported product barcode formats such as EAN-13, EAN-8, UPC-A and UPC-E. The scanner decodes the barcode data; it does not automatically look up product names or prices in a product database.",
        },
        {
          question: "Does the scanner require an app?",
          answer:
            "No. You can use it directly in a supported web browser on a smartphone, tablet or computer.",
        },
        {
          question: "Are my images uploaded to a server?",
          answer:
            "No. Barcode decoding takes place in your browser. The selected image is processed locally and is not sent to a ToolsAB backend.",
        },
        {
          question: "Why is my camera not working?",
          answer:
            "Make sure your browser supports camera access and that you have granted permission. Camera access generally requires HTTPS on a deployed website. You can also use the image upload option.",
        },
        {
          question: "Does scanning a barcode show product details?",
          answer:
            "The scanner reads the encoded barcode value. Product names, descriptions, prices and other catalogue details require a separate product database or lookup service.",
        },
      ]}
      note="Barcode scanning is performed in your browser. Product identification and price lookup are not included."
    />
  );
}
