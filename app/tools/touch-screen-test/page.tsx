
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import TouchScreenTest from "./TouchScreenTest";

export const metadata: Metadata = {
  title: "Touch Screen Test Online – Test Touchscreen & Multi-Touch | ToolsAB",
  description:
    "Test your touchscreen online for touch response, finger movement and multi-touch input. Check touchscreen interaction directly in your browser for free.",
  alternates: {
    canonical: "https://toolsab.com/tools/touch-screen-test",
  },
};

export default function TouchScreenTestPage() {
  return (
    <ToolLandingPage
      toolContent={<TouchScreenTest />}
      title="Free Online Touch Screen Test"
      summary="Test touchscreen responsiveness using an interactive test area. Check touch contacts, dragging, pointer movement and simultaneous inputs without installing an application."
      highlights={[
        "Test touchscreen input directly in your browser.",
        "Check touch and drag responsiveness.",
        "View active pointer contacts.",
        "Test simultaneous multi-touch interactions.",
        "Identify touch, mouse and stylus input types.",
        "No downloads, accounts or external APIs required.",
      ]}
      steps={[
        "Open this page on the touchscreen device you want to test.",
        "Touch or tap inside the interactive test area.",
        "Move your finger around to check tracking.",
        "Use multiple fingers simultaneously to test multi-touch.",
        "Review the contact and movement statistics.",
        "Click Reset Test to start again.",
      ]}
      faqs={[
        {
          question: "How do I test my touchscreen?",
          answer:
            "Open the test on your touchscreen device and tap different areas of the interactive test area. Drag your finger to check movement tracking and use multiple fingers to test simultaneous contacts.",
        },
        {
          question: "Can I test multi-touch?",
          answer:
            "Yes. Place multiple fingers on the test area simultaneously. The tool displays the number of active pointer contacts reported by your browser.",
        },
        {
          question: "Can I use this test on a laptop?",
          answer:
            "Yes. You can open it on a laptop, but a laptop without a touchscreen will only report mouse input. Actual touchscreen testing requires a touchscreen device.",
        },
        {
          question: "Does this test detect dead zones?",
          answer:
            "It can help you manually check different areas of the screen by touching them. It cannot automatically certify hardware condition or identify every physical touchscreen defect.",
        },
        {
          question: "Does this touchscreen test work on mobile?",
          answer:
            "It works in modern mobile browsers that support Pointer Events. Results can vary by device, operating system and browser.",
        },
        {
          question: "Does this tool collect touch data?",
          answer:
            "The test processes pointer events locally in the browser. It does not need an account, backend or external API.",
        },
      ]}
      note="This tool checks browser-reported pointer input. It cannot measure physical touch accuracy or independently verify the hardware's maximum multi-touch capability."
    />
  );
}
