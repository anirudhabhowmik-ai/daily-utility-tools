
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import KeyboardTester from "./KeyboardTester";

export const metadata: Metadata = {
  title: "Free Keyboard Tester Online – Test All Keyboard Keys | ToolsAB",
  description:
    "Test your keyboard online for free. Check individual keys, detect unresponsive keys, test multiple key presses and inspect your keyboard layout instantly.",
  alternates: {
    canonical: "https://toolsab.com/tools/keyboard-tester",
  },
};

export default function KeyboardTesterPage() {
  return (
    <ToolLandingPage
      toolContent={<KeyboardTester />}
      title="Free Online Keyboard Tester"
      summary="Check whether your keyboard keys are responding correctly with this free online keyboard tester. Press keys on your physical keyboard and watch them light up on the virtual keyboard. No downloads or registration required."
      highlights={[
        "Test individual keyboard keys directly in your browser.",
        "See detected keys highlighted instantly.",
        "Check multiple key presses at the same time.",
        "Test letters, numbers, function keys and navigation keys.",
        "Track how many keys have been detected.",
        "Works without installing software or creating an account.",
      ]}
      steps={[
        "Open the keyboard tester on your computer.",
        "Click inside the keyboard test area if needed.",
        "Press each key on your physical keyboard.",
        "Check whether the corresponding virtual key lights up.",
        "Test multiple keys together if needed.",
        "Press Reset test to start again.",
      ]}
      faqs={[
        {
          question: "How do I test whether my keyboard is working?",
          answer:
            "Open the keyboard tester and press keys on your physical keyboard. If a corresponding key lights up on the virtual keyboard, your browser has detected that key.",
        },
        {
          question: "Can I test individual keyboard keys?",
          answer:
            "Yes. Press individual keys such as letters, numbers, function keys, Enter, Shift and other supported keys to check whether they are detected.",
        },
        {
          question: "Can I test multiple keys at once?",
          answer:
            "Yes. You can hold down multiple keys simultaneously. The tester highlights the keys that the browser detects while they are pressed.",
        },
        {
          question: "Why is my keyboard key not lighting up?",
          answer:
            "The key might not be detected by your browser, operating system or keyboard. Some system shortcuts, multimedia keys and special laptop function keys may be intercepted before reaching the webpage.",
        },
        {
          question: "Can this tool detect a physically damaged key?",
          answer:
            "It can help identify keys that do not produce detectable input, but it cannot determine the exact hardware problem. A key may have a mechanical, electrical or software-related issue.",
        },
        {
          question: "Does this keyboard tester work on laptops?",
          answer:
            "Yes. It works with many laptop keyboards and external USB or wireless keyboards, provided the browser receives their key events.",
        },
      ]}
      note="This tool checks keyboard input received by your browser. It cannot guarantee that every special, multimedia or system-level key will be detected."
    />
  );
}
