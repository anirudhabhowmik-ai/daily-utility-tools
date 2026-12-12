
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RefreshRateTest from "./RefreshRateTest";

export const metadata: Metadata = {
  title: "Monitor Refresh Rate Test Online – Check Your Hz | ToolsAB",
  description:
    "Test your monitor's refresh rate online. Measure browser frame timing, view estimated Hz and frame intervals, and check display performance for free.",
  alternates: {
    canonical: "https://toolsab.com/tools/refresh-rate-test",
  },
};

export default function RefreshRateTestPage() {
  return (
    <ToolLandingPage
      toolContent={<RefreshRateTest />}
      title="Free Monitor Refresh Rate Test Online"
      summary="Check your display's estimated refresh rate with a browser-based frame timing test. View estimated Hz, frame intervals and collected samples without installing software."
      highlights={[
        "Estimate display refresh rate using browser animation frames.",
        "View estimated Hz and frame interval measurements.",
        "See average, fastest and slowest frame intervals.",
        "Run the test directly in your browser without installing software.",
        "No account, backend or external API required.",
      ]}
      steps={[
        "Close unnecessary applications and keep this browser tab active.",
        "Click Start Refresh Rate Test.",
        "Wait for the five-second measurement to finish.",
        "Review the estimated refresh rate and frame timing results.",
        "Run the test again if browser activity interrupted the measurement.",
      ]}
      faqs={[
        {
          question: "What is a monitor refresh rate?",
          answer:
            "Refresh rate is the number of times a display can update its image per second. It is measured in hertz (Hz). Common display settings include 60Hz, 75Hz, 120Hz, 144Hz and 240Hz.",
        },
        {
          question: "Can this test detect a 144Hz or 240Hz monitor?",
          answer:
            "It can estimate browser animation frame timing at higher rates when the browser, operating system and display pipeline allow it. The result is not a direct hardware reading.",
        },
        {
          question: "Why does my result show a lower refresh rate?",
          answer:
            "The browser may be limited by display settings, battery-saving modes, graphics performance, background activity or browser frame scheduling. Check your operating system's advanced display settings too.",
        },
        {
          question: "Does this test change my monitor refresh rate?",
          answer:
            "No. It only measures browser animation frame timing. To change your display refresh rate, use your operating system's display settings.",
        },
        {
          question: "Is this refresh rate test accurate?",
          answer:
            "It provides an estimate based on requestAnimationFrame timing. Browser scheduling and display configuration can affect the result, so it should not be treated as a precise hardware measurement.",
        },
      ]}
      note="This test estimates browser frame timing and does not directly access your monitor's hardware refresh-rate setting. Keep the tab active for more consistent measurements."
    />
  );
}
