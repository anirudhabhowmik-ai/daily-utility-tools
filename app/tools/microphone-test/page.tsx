
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import MicrophoneTest from "./MicrophoneTest";

export const metadata: Metadata = {
  title: "Free Online Microphone Test – Check Your Mic | ToolsAB",
  description:
    "Test your microphone online for free. Check live microphone input, monitor sound levels, select audio devices and troubleshoot microphone problems.",
  alternates: {
    canonical: "https://toolsab.com/tools/microphone-test",
  },
};

export default function MicrophoneTestPage() {
  return (
    <ToolLandingPage
      toolContent={<MicrophoneTest />}
      title="Free Online Microphone Test"
      summary="Check whether your microphone is working with this free online microphone tester. Speak into your microphone and watch the live audio level respond. Test built-in microphones, USB microphones and headsets directly in your browser."
      highlights={[
        "Check live microphone input and sound levels.",
        "View a real-time audio level meter.",
        "Select between available microphone devices.",
        "Test built-in, USB and headset microphones.",
        "Get help with common microphone permission problems.",
        "No downloads, registration or audio uploads required.",
      ]}
      steps={[
        "Connect your microphone or headset.",
        "Click Start microphone test.",
        "Allow microphone access when your browser requests permission.",
        "Speak into your microphone and watch the audio meter.",
        "Select another microphone if you want to test a different device.",
        "Click Stop test when finished.",
      ]}
      faqs={[
        {
          question: "How can I test my microphone online?",
          answer:
            "Open the microphone tester, click Start microphone test and allow microphone access. Speak into your microphone and watch the live audio meter to see whether sound is reaching your browser.",
        },
        {
          question: "Why is my microphone not detecting sound?",
          answer:
            "Check that your microphone is connected, selected as the correct input device and not muted. Also check your browser's microphone permission and your computer's input settings.",
        },
        {
          question: "Do I need to install software to test my microphone?",
          answer:
            "No. This tool uses your browser's built-in microphone and audio capabilities. You need a supported browser and microphone permission.",
        },
        {
          question: "Can I test an external USB microphone?",
          answer:
            "Yes. Connect your USB microphone, allow browser access and select it from the microphone device list if it appears.",
        },
        {
          question: "Does this microphone test record my voice?",
          answer:
            "No. The tool processes audio locally to measure the live sound level. It does not record, save or upload your voice.",
        },
        {
          question: "Why does my browser ask for microphone permission?",
          answer:
            "Browsers require permission before a website can access a microphone. Allow access to use the microphone test. You can manage or revoke this permission through your browser settings.",
        },
        {
          question: "Can this tool measure microphone quality?",
          answer:
            "It can show whether audio input is reaching the browser and indicate its relative level. It does not provide a complete assessment of recording quality, frequency response or background noise.",
        },
      ]}
      note="Microphone access generally requires HTTPS or localhost. Audio level readings are relative indicators, not professional microphone measurements."
    />
  );
}
