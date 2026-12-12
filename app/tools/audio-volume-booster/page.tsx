
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import AudioVolumeBooster from "./AudioVolumeBooster";

export const metadata: Metadata = {
  title: "Free Audio Volume Booster Online – Increase Audio Volume | ToolsAB",
  description:
    "Increase audio volume online up to 500%. Boost quiet MP3, WAV and other browser-supported audio files, preview the result, and download enhanced audio as WAV.",
  alternates: {
    canonical: "https://toolsab.com/tools/audio-volume-booster",
  },
};

export default function AudioVolumeBoosterPage() {
  return (
    <ToolLandingPage
      toolContent={<AudioVolumeBooster />}
      title="Free Audio Volume Booster Online"
      summary="Increase the volume of quiet audio recordings directly in your browser. Choose your preferred volume level, preview the original recording, and download the enhanced audio as a WAV file without uploading it to a server."
      highlights={[
        "Boost audio volume up to 500%",
        "Reduce audio volume when needed",
        "Preview the original audio recording",
        "Download enhanced audio as WAV",
        "Supports common browser-compatible audio formats",
        "No account, API key, or server upload required",
      ]}
      steps={[
        "Choose an audio file from your device.",
        "Select a volume level using the slider or preset buttons.",
        "Preview the original recording.",
        "Click Apply Volume & Process to create the enhanced audio.",
        "Preview the result and download the WAV file.",
      ]}
      faqs={[
        {
          question: "What is an audio volume booster?",
          answer:
            "An audio volume booster increases or decreases the amplitude of an audio recording. It can help make quiet recordings louder before saving a new audio file.",
        },
        {
          question: "How much can I boost the audio?",
          answer:
            "You can select a gain level from 50% to 500%. The final audible loudness also depends on the original recording and whether its signal clips.",
        },
        {
          question: "Can I boost MP3 files?",
          answer:
            "Yes, if your browser can decode the MP3 file. The processed result is exported as a WAV file.",
        },
        {
          question: "Will boosting volume improve poor audio quality?",
          answer:
            "Increasing volume makes the audio signal louder, but it does not automatically remove background noise or repair distorted recordings. Excessive gain can introduce clipping and distortion.",
        },
        {
          question: "What is the output format?",
          answer:
            "The enhanced recording is exported as a WAV file using 16-bit PCM audio. The original sample rate is retained.",
        },
        {
          question: "Are my audio files uploaded?",
          answer:
            "No. Audio decoding and processing take place locally in your browser. Files are not uploaded to a ToolsAB processing server.",
        },
        {
          question: "Why does my boosted audio sound distorted?",
          answer:
            "The selected gain may push the audio signal beyond its maximum digital level. Try a lower volume setting to reduce clipping and distortion.",
        },
      ]}
      note="Volume boosting increases signal amplitude and may cause clipping or distortion. Choose a moderate gain when the original recording is already loud. Processing happens locally in your browser."
    />
  );
}
