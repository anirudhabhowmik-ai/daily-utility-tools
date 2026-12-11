
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import DeadPixelTest from "./DeadPixelTest";

export const metadata: Metadata = {
  title: "Free Dead Pixel Test Online – Check Your Screen | ToolsAB",
  description:
    "Test your monitor, laptop or phone screen for dead and stuck pixels using full-screen solid colors. Free online dead pixel checker that works in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/dead-pixel-test",
  },
};

export default function DeadPixelTestPage() {
  return (
    <ToolLandingPage
      toolContent={<DeadPixelTest />}
      title="Free Dead Pixel Test Online"
      summary="Check your display for dead pixels, stuck pixels and unusual color spots using a series of full-screen colors. Works directly in your browser without installing software."
      highlights={[
        "Test with eight solid display colors",
        "Fullscreen testing for monitors and mobile screens",
        "Keyboard shortcuts for quick color switching",
        "No downloads, registration or account required",
        "Runs locally in your browser",
      ]}
      steps={[
        "Open the dead pixel test and click Start Test.",
        "View each full-screen color carefully.",
        "Look for pixels that appear black, discolored or different from surrounding pixels.",
        "Switch between colors using the on-screen buttons or keyboard shortcuts.",
        "Exit fullscreen when you finish inspecting your display.",
      ]}
      faqs={[
        {
          question: "What is a dead pixel?",
          answer:
            "A dead pixel is a pixel on a display that does not function correctly and may appear as a permanently black or unlit dot.",
        },
        {
          question: "What is a stuck pixel?",
          answer:
            "A stuck pixel is a pixel that remains lit in one or more colors instead of displaying the expected color.",
        },
        {
          question: "How do I check for dead pixels?",
          answer:
            "Display solid colors across your entire screen and carefully inspect the display for tiny dots that look different from the surrounding area.",
        },
        {
          question: "Can this tool automatically detect dead pixels?",
          answer:
            "No. This tool displays test colors for visual inspection. You need to identify unusual pixels yourself.",
        },
        {
          question: "Does this tool work on mobile phones?",
          answer:
            "Yes. You can use the test on supported mobile browsers, tablets, laptops and desktop monitors.",
        },
        {
          question: "Can this tool repair dead pixels?",
          answer:
            "No. It helps you identify possible display pixel problems but cannot repair hardware defects.",
        },
      ]}
      note="This is a visual display test, not an automatic hardware diagnostic. Results depend on your screen and visual inspection."
    />
  );
}
