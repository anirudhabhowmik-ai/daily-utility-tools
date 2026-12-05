import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import TextToSpeech from "./TextToSpeech";

export const metadata: Metadata = {
  title: "Text to Speech Reader Online — Browser Voices | ToolsAB",
  description: "Read text aloud with speech voices available in your browser. Adjust voice, rate, pitch and volume; no account or text upload is needed.",
  alternates: { canonical: "/tools/text-to-speech" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<TextToSpeech />}
    title="Text to Speech Reader"
    summary="Listen to a short passage with your browser's built-in speech engine. Pick an installed voice, tune the speaking rate, pitch and volume, then pause or resume playback."
    highlights={[
      "Choose among voices exposed by your browser and operating system.",
      "Adjust speed, pitch and playback volume.",
      "Pause, resume or stop speech from the page.",
      "Text is handled by the browser speech-synthesis API, not uploaded by this tool.",
    ]}
    steps={[
      "Type or paste up to 5,000 characters in the text box.",
      "Select a voice if your browser exposes multiple choices.",
      "Adjust the speed, pitch and volume to suit your preference.",
      "Press Speak, then use Pause, Resume or Stop as needed.",
    ]}
    faqs={[
      { question: "Can I download the spoken audio?", answer: "No. This version plays speech through the browser's built-in speech-synthesis API and does not provide an audio file export." },
      { question: "Why are no voice choices shown?", answer: "Voices are supplied by the browser and operating system. They may take a moment to load, or your device may expose only its default voice." },
      { question: "Does this tool send my text to a server?", answer: "This page passes text to the browser speech API and does not send it to a ToolsAB processing server. Some platforms can rely on operating-system or vendor voice services; check your device settings for sensitive text." },
      { question: "Will it sound the same on every device?", answer: "No. Available voices, pronunciation and controls vary across browsers and installed voice packages." },
    ]}
    note="Speech synthesis is not available in every browser. This tool provides playback only; it cannot guarantee a voice, offline operation, or an MP3/WAV download."
  />;
}
