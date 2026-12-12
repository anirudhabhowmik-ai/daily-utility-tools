
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import GamepadTester from "./GamepadTester";

export const metadata: Metadata = {
  title: "Free Gamepad Tester Online – Test Controller Buttons & Joysticks | ToolsAB",
  description:
    "Test your game controller online for free. Check gamepad buttons, analog sticks, triggers and live input values using your browser. No downloads or installation required.",
  alternates: {
    canonical: "https://toolsab.com/tools/gamepad-tester",
  },
};

export default function GamepadTesterPage() {
  return (
    <ToolLandingPage
      toolContent={<GamepadTester />}
      title="Free Online Gamepad Tester"
      summary="Test your game controller directly in your browser. Check button responses, analog stick movement, trigger pressure and live controller inputs without installing additional software."
      highlights={[
        "Detect connected game controllers automatically.",
        "Test individual buttons and see live press status.",
        "Monitor analog stick movement in real time.",
        "View trigger pressure and button values.",
        "Check controller information and supported mapping.",
        "Works locally using the browser Gamepad API.",
      ]}
      steps={[
        "Connect your controller using USB or Bluetooth.",
        "Press any controller button to activate browser detection.",
        "Select your connected controller.",
        "Open Buttons & Triggers to test each button.",
        "Open Analog Sticks and move the joysticks in every direction.",
      ]}
      faqs={[
        {
          question: "How do I test my gamepad online?",
          answer:
            "Connect your controller, press any button, and select the detected controller. The tool displays live button and joystick input values.",
        },
        {
          question: "Which controllers are supported?",
          answer:
            "Controllers exposed through the browser Gamepad API may work, including many Xbox, PlayStation and generic USB or Bluetooth gamepads. Compatibility depends on your browser, operating system and controller.",
        },
        {
          question: "Why is my controller not detected?",
          answer:
            "Some browsers only expose a controller after you press a button. Try reconnecting it, pressing a button, and using a recent version of Chrome, Edge or Firefox.",
        },
        {
          question: "Can I test analog sticks?",
          answer:
            "Yes. The analog stick section displays the X and Y axis readings and a visual indicator showing the current stick position.",
        },
        {
          question: "Can I test controller triggers?",
          answer:
            "Yes. Trigger readings are displayed with button values. Some controllers report gradual trigger pressure, while others report simple pressed or released states.",
        },
        {
          question: "Does this tool upload controller data?",
          answer:
            "No. Controller inputs are read locally through your browser's Gamepad API. No controller data is sent to a ToolsAB server.",
        },
        {
          question: "Does the tool work on mobile?",
          answer:
            "It may work on mobile browsers that support the Gamepad API and the connected controller. Support varies by device and browser.",
        },
      ]}
      note="Controller detection and button mapping vary by browser, operating system and hardware. The tool reports the inputs exposed by your browser; it cannot guarantee that every physical controller feature is available."
    />
  );
}
