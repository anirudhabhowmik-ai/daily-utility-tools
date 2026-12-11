
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import MouseTester from "./MouseTester";

export const metadata: Metadata = {
  title: "Free Online Mouse Tester – Test Mouse Buttons & Scroll | ToolsAB",
  description:
    "Test your mouse online for free. Check left, right and middle buttons, double clicks, mouse movement and scroll wheel functionality instantly.",
  alternates: {
    canonical: "https://toolsab.com/tools/mouse-tester",
  },
};

export default function MouseTesterPage() {
  return (
    <ToolLandingPage
      toolContent={<MouseTester />}
      title="Free Online Mouse Tester"
      summary="Check whether your mouse buttons, scroll wheel and movement are working correctly. This free online mouse tester detects left, right and middle clicks, tracks mouse movement and helps you test double-click functionality directly in your browser."
      highlights={[
        "Test left, right and middle mouse buttons.",
        "Check mouse clicks with live counters.",
        "Test double-click functionality.",
        "Check mouse wheel scrolling.",
        "Track mouse movement and pointer coordinates.",
        "Works directly in your browser without downloads.",
      ]}
      steps={[
        "Open the mouse tester on your computer.",
        "Move your mouse inside the testing area.",
        "Click the left, right and middle mouse buttons.",
        "Check the click counters for each button.",
        "Try double-clicking and scrolling with your mouse wheel.",
        "Press Reset test to clear the results.",
      ]}
      faqs={[
        {
          question: "How do I test my mouse online?",
          answer:
            "Move your mouse into the testing area and click its buttons. The tester displays detected clicks, mouse movement and scroll events.",
        },
        {
          question: "How can I test my left mouse button?",
          answer:
            "Move your mouse into the testing area and click the left button. The left-click counter should increase when the browser detects the click.",
        },
        {
          question: "How do I test my right mouse button?",
          answer:
            "Right-click inside the testing area. The browser context menu is disabled in that area so the tester can detect the right-click event.",
        },
        {
          question: "How can I test my mouse scroll wheel?",
          answer:
            "Move your mouse over the testing area and scroll up or down using the wheel. The scroll event counter will increase when scrolling is detected.",
        },
        {
          question: "Can this tool detect mouse double-click problems?",
          answer:
            "The tester counts two consecutive clicks of the same button within 400 milliseconds as a double click. It can help you inspect click behavior, but it cannot diagnose the physical switch.",
        },
        {
          question: "Does this mouse tester work with a laptop touchpad?",
          answer:
            "It may detect clicks and movement from many touchpads, but touchpad gestures and simulated clicks can behave differently from a physical mouse.",
        },
        {
          question: "Can I test additional mouse buttons?",
          answer:
            "This version tests the standard left, right and middle buttons. Additional side buttons may not be exposed to the webpage by the browser.",
        },
      ]}
      note="This tool detects mouse events received by your browser. It cannot diagnose physical hardware faults, and some additional mouse buttons or operating-system gestures may not be detectable."
    />
  );
}
