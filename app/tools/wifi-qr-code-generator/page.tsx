
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import WifiQRCodeGenerator from "./WiFiQRCodeGenerator";

export const metadata: Metadata = {
  title: "Free WiFi QR Code Generator - Create WiFi QR Codes | ToolsAB",
  description:
    "Create a WiFi QR code with your network name and password. Customize and download your WiFi QR code as a PNG or SVG image.",
  alternates: {
    canonical: "/tools/wifi-qr-code-generator",
  },
};

export default function WifiQRCodeGeneratorPage() {
  return (
    <ToolLandingPage
      title="Free WiFi QR Code Generator"
      summary="Create a scannable QR code for your wireless network. Enter your WiFi name, password, and security type, then download the code to help guests connect without manually typing your network details."
      toolContent={<WifiQRCodeGenerator />}
      highlights={[
        "Create QR codes for WPA, WPA2, WPA3, WEP, and open WiFi networks.",
        "Customize QR code and background colors.",
        "Download your QR code as a PNG or SVG image.",
        "Set whether your network is hidden.",
        "Generate your QR code directly in your browser.",
        "No account or registration required.",
      ]}
      steps={[
        "Enter your WiFi network name (SSID).",
        "Choose your network security type.",
        "Enter your WiFi password if your network uses one.",
        "Choose your QR code colors and image size.",
        "Select Generate WiFi QR Code and download your image.",
      ]}
      faqs={[
        {
          question: "What is a WiFi QR code?",
          answer:
            "A WiFi QR code stores wireless network details in a format that compatible phones and QR scanner apps can recognize. Instead of typing the network name and password, a guest can scan the code to start the connection process.",
        },
        {
          question: "Does this WiFi QR code generator upload my password?",
          answer:
            "The QR code is generated in your browser using JavaScript. This tool does not send your WiFi details to a ToolsAB server. Your browser and device still control their own local data and clipboard behavior.",
        },
        {
          question: "Which WiFi security types are supported?",
          answer:
            "The generator supports WPA-family networks, WEP networks, and open networks that do not require a password. Select the security type that matches your router settings.",
        },
        {
          question: "Can I use a WiFi QR code for WPA2 or WPA3?",
          answer:
            "Choose the WPA / WPA2 / WPA3 option. The QR code uses the common WPA WiFi QR format. Whether a device can connect depends on its operating system, scanner, and network compatibility.",
        },
        {
          question: "Can I create a QR code for a hidden WiFi network?",
          answer:
            "Yes. Enter the exact network name and enable the Hidden network option before generating the QR code.",
        },
        {
          question: "Can I print my WiFi QR code?",
          answer:
            "Yes. Download the PNG or SVG image and place it in a document, sign, or label before printing. Test the printed code with a phone before sharing it.",
        },
        {
          question: "Why is my WiFi QR code not working?",
          answer:
            "Check that the network name, password, and security type exactly match your router settings. Also make sure the QR code has enough contrast and that the phone or scanner supports WiFi QR codes.",
        },
        {
          question: "Can anyone connect to my WiFi using this QR code?",
          answer:
            "Anyone who can scan a working WiFi QR code may be able to connect to that network. Only share the code with people you trust, and change your WiFi password if you need to revoke access.",
        },
      ]}
      note="A WiFi QR code contains the network details you enter, including the password for secured networks. Keep downloaded QR images private and test the code before distributing it."
    />
  );
}
