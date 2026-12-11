import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import SpeakerTest from "./SpeakerTest";

export const metadata: Metadata = {
  title: "Free Online Speaker Test – Test Left & Right Speakers | ToolsAB",
  description:
    "Test your speakers online for free. Check left and right audio channels, test stereo sound, adjust tone frequency and volume, and check your speaker output directly in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/speaker-test",
  },
};

export default function SpeakerTestPage() {
  return (
    <ToolLandingPage
      toolContent={<SpeakerTest />}
      title="Free Online Speaker Test"
      summary="Check whether your speakers or headphones are producing sound correctly with this free online speaker test. Play separate left and right channel tones, test both channels, and adjust the sound frequency and volume directly in your browser."
      highlights={[
        "Test left and right speaker channels independently.",
        "Play a tone through both audio channels.",
        "Adjust test frequency from 100 Hz to 2,000 Hz.",
        "Control the test volume.",
        "Works with supported desktop and mobile browsers.",
        "No software installation, account or audio upload required.",
      ]}
      steps={[
        "Connect your speakers or headphones to your device.",
        "Set your device volume to a comfortable level.",
        "Select Test left to check the left audio channel.",
        "Select Test right to check the right audio channel.",
        "Use Test both speakers to check the center audio output.",
        "Adjust the frequency and test volume if required.",
      ]}
      faqs={[
        {
          question: "How do I test my speakers online?",
          answer:
            "Open the speaker tester and select the left, right or both-speaker test. Your browser plays a short audio tone through the selected channel. Listen to check whether the sound comes from the expected speaker.",
        },
        {
          question: "How can I test my left and right speakers separately?",
          answer:
            "Select Test left to send a tone to the left audio channel, then select Test right to send a tone to the right audio channel. This helps identify a silent or incorrectly connected channel.",
        },
        {
          question: "Can I test headphones with this tool?",
          answer:
            "Yes. Connect your headphones to your device and use the left and right tests to check both earcups. Make sure your device's audio output is set to the connected headphones.",
        },
        {
          question: "Why is there no sound during the test?",
          answer:
            "Check your device volume, browser audio settings, connected speaker or headphone cable, and selected audio output. Also make sure the browser tab is not muted. Some browsers require a user interaction before audio can play.",
        },
        {
          question: "Can I test stereo sound?",
          answer:
            "Yes. The separate left and right tests help check stereo channel output. The both-speaker test sends the same tone to both channels.",
        },
        {
          question: "Is this speaker test safe?",
          answer:
            "The tool plays short audio tones. Start with a low volume and increase it gradually. Avoid high volume, particularly when using headphones.",
        },
        {
          question: "Does this tool record or upload audio?",
          answer:
            "No. The test generates tones directly in your browser using the Web Audio API. It does not record microphone audio or upload sound to a server.",
        },
      ]}
      note="This tool checks audio output through your browser. It cannot measure speaker sound quality, diagnose hardware damage, or guarantee that a speaker is functioning correctly."
    />
  );
}