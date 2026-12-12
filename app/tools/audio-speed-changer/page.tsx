
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import AudioSpeedChanger from "./AudioSpeedChanger";

export const metadata: Metadata = {
  title: "Free Audio Speed Changer Online – Speed Up or Slow Down Audio | ToolsAB",
  description:
    "Speed up or slow down audio online. Adjust playback speed from 0.5x to 2x, preview your recording, and download the modified audio as WAV. Free browser-based tool.",
  alternates: {
    canonical: "https://toolsab.com/tools/audio-speed-changer",
  },
};

export default function AudioSpeedChangerPage() {
  return (
    <ToolLandingPage
      toolContent={<AudioSpeedChanger />}
      title="Free Audio Speed Changer Online"
      summary="Change the speed of your audio recordings directly in your browser. Slow down audio for easier listening or speed it up to save time. Preview your changes and download the processed recording as a WAV file."
      highlights={[
        "Slow down audio or speed it up",
        "Adjust speed from 0.5x to 2x",
        "Preview the original recording",
        "Download modified audio as WAV",
        "No account or API key required",
        "Audio processing happens locally in your browser",
      ]}
      steps={[
        "Choose an audio file from your device.",
        "Select a speed using the slider or preset buttons.",
        "Check the estimated output duration.",
        "Click Apply Speed & Process.",
        "Preview the modified recording and download the WAV file.",
      ]}
      faqs={[
        {
          question: "How do I change audio speed online?",
          answer:
            "Upload an audio file, select a playback speed between 0.5x and 2x, and click Apply Speed & Process. You can then preview and download the modified audio.",
        },
        {
          question: "Can I slow down audio?",
          answer:
            "Yes. Select a speed below 1x, such as 0.5x or 0.75x, to make the audio play more slowly.",
        },
        {
          question: "Can I speed up audio?",
          answer:
            "Yes. Select a speed above 1x, such as 1.25x, 1.5x, or 2x, to make the recording play faster.",
        },
        {
          question: "Does changing audio speed affect pitch?",
          answer:
            "Yes. This tool changes playback rate, so slowing audio also lowers its pitch, while speeding it up raises its pitch. It does not use pitch-preserving time stretching.",
        },
        {
          question: "Which output format is supported?",
          answer:
            "The processed recording is exported as a WAV file using 16-bit PCM audio at 44.1 kHz.",
        },
        {
          question: "Are my audio files uploaded?",
          answer:
            "No. Audio decoding and processing take place locally in your browser. Your audio files are not uploaded to a ToolsAB server.",
        },
        {
          question: "Why can't I open my audio file?",
          answer:
            "Audio format and codec support depends on your browser. Try using a standard MP3 or WAV file if another format cannot be decoded.",
        },
      ]}
      note="This tool changes playback rate and pitch together. It exports WAV audio and processes files locally in your browser. Large files may require significant memory."
    />
  );
}
