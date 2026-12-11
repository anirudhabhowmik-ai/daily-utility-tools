import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import WebcamTest from "./WebcamTest";

export const metadata: Metadata = {
  title: "Free Online Webcam Test – Test Your Camera | ToolsAB",
  description:
    "Test your webcam online with a live camera preview. Check camera quality, switch between cameras, mirror your video, and capture a test photo.",
  alternates: {
    canonical: "https://toolsab.com/tools/webcam-test",
  },
};

export default function WebcamTestPage() {
  return (
    <ToolLandingPage
      toolContent={<WebcamTest />}
      title="Free Online Webcam Test"
      summary="Check whether your webcam is working properly with a live preview. Test your camera, switch between available devices, and capture a sample photo directly in your browser."
      highlights={[
        "Live webcam preview",
        "Switch between available cameras",
        "Mirror your camera preview",
        "Capture and download a test photo",
        "No video upload or account required",
      ]}
      steps={[
        "Click Start Webcam to request camera access.",
        "Allow camera permission when your browser asks.",
        "Check the live preview to see whether your camera is working.",
        "Select another camera if multiple devices are connected.",
        "Capture a photo to check the image quality, then download it if needed.",
      ]}
      faqs={[
        {
          question: "How can I test my webcam online?",
          answer:
            "Open the webcam test and click Start Webcam. Allow camera access in your browser. If your webcam is working, its live video preview will appear on the screen.",
        },
        {
          question: "Why is my webcam not working?",
          answer:
            "Check whether your camera is connected, browser camera permission is enabled, and another application is not already using it. You can also try restarting your browser.",
        },
        {
          question: "Can I test more than one webcam?",
          answer:
            "Yes. If your computer has multiple cameras, use the camera device selector to switch between available devices.",
        },
        {
          question: "Does this webcam test record or upload my video?",
          answer:
            "No. The tool displays your camera feed locally in your browser. It does not upload your video to ToolsAB. A photo is only captured when you click the Capture Photo button.",
        },
        {
          question: "Why does the webcam test ask for permission?",
          answer:
            "Browsers require your permission before a website can access your camera. You can allow or block this permission using your browser's site settings.",
        },
        {
          question: "Does the webcam test work on mobile devices?",
          answer:
            "It can work on supported mobile browsers that provide camera access. Camera availability and device selection may vary depending on your phone and browser.",
        },
      ]}
      note="Camera access generally requires HTTPS or localhost. Your browser must support the MediaDevices API, and you must grant camera permission. Camera resolution and quality depend on your device."
    />
  );
}