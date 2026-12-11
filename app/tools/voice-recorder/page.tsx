import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import VoiceRecorder from "./VoiceRecorder";

export const metadata: Metadata = {
  title: "Free Online Voice Recorder – Record & Download Audio | ToolsAB",
  description:
    "Record your voice online for free with this browser-based voice recorder. Record audio, pause and resume, listen to playback, and download your recording without installing software.",
  alternates: {
    canonical: "https://toolsab.com/tools/voice-recorder",
  },
};

export default function VoiceRecorderPage() {
  return (
    <ToolLandingPage
      toolContent={<VoiceRecorder />}
      title="Free Online Voice Recorder"
      summary="Record your voice directly in your browser with this free online voice recorder. Capture audio using your microphone, pause or resume whenever needed, listen to your recording and download the audio file to your device."
      highlights={[
        "Record voice using your device microphone.",
        "Pause and resume recordings whenever needed.",
        "Listen to your recording before downloading.",
        "Download recordings in a browser-supported audio format.",
        "View recording duration and file size.",
        "No account, software installation or audio upload required.",
      ]}
      steps={[
        "Open the voice recorder and click Start recording.",
        "Allow microphone access when prompted by your browser.",
        "Speak clearly into your microphone.",
        "Use Pause and Resume to control your recording.",
        "Click Stop when you have finished.",
        "Play your recording and download the audio file.",
      ]}
      faqs={[
        {
          question: "How do I record my voice online?",
          answer:
            "Open the voice recorder, click Start recording and allow microphone access. Speak into your microphone, then click Stop when finished. You can listen to the recording and download it.",
        },
        {
          question: "Can I pause and resume a recording?",
          answer:
            "Yes. Use the Pause button to temporarily stop recording and Resume to continue. Your existing audio remains part of the same recording.",
        },
        {
          question: "Where are my voice recordings saved?",
          answer:
            "The recording is kept in your browser during the current page session. It is not automatically uploaded to a server. Download your recording if you want to keep it permanently.",
        },
        {
          question: "What audio format does the recorder use?",
          answer:
            "The recorder selects a supported audio format based on your browser, such as WebM, MP4 or Ogg. The downloaded file uses an extension matching the detected recording format.",
        },
        {
          question: "Why is my microphone not working?",
          answer:
            "Check whether your microphone is connected, selected as the input device and allowed in your browser's site permissions. Close other applications that may be using the microphone and try again.",
        },
        {
          question: "Does the voice recorder work on mobile devices?",
          answer:
            "It can work on supported mobile browsers that provide microphone access and the MediaRecorder API. Browser and device compatibility may vary.",
        },
        {
          question: "Do I need to install an application?",
          answer:
            "No. You can record directly in a supported web browser without installing a separate recording application.",
        },
        {
          question: "Is there a recording time limit?",
          answer:
            "The tool does not impose a fixed recording duration. However, available device memory, browser limits and storage capacity can affect how long you can record.",
        },
      ]}
      note="Microphone access generally requires HTTPS or localhost. Browser compatibility and supported audio formats vary by device. Download recordings before leaving or refreshing the page."
    />
  );
}