
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import AudioJoiner from "./AudioJoiner";

export const metadata: Metadata = {
  title: "Free Audio Joiner Online – Merge Audio Files | ToolsAB",
  description:
    "Join multiple audio files online into one WAV file. Arrange tracks, preview audio, and download your combined recording. Free browser-based audio joiner.",
  alternates: {
    canonical: "https://toolsab.com/tools/audio-joiner",
  },
};

export default function AudioJoinerPage() {
  return (
    <ToolLandingPage
      toolContent={<AudioJoiner />}
      title="Free Audio Joiner Online"
      summary="Combine multiple audio files into one continuous audio track. Add your recordings, arrange their order, preview each file, and download the combined audio as a WAV file. Audio processing happens directly in your browser."
      highlights={[
        "Join multiple audio files into one track",
        "Arrange audio files in your preferred order",
        "Preview individual audio files before joining",
        "Download the combined result as a WAV file",
        "No account, registration, or API key required",
        "Browser-based processing for better file privacy",
      ]}
      steps={[
        "Click Choose Audio Files or drag and drop your audio files into the upload area.",
        "Add at least two audio files that your browser can decode.",
        "Preview individual tracks and use the up and down arrows to arrange their order.",
        "Click Join Audio Files and wait for the browser to process the recordings.",
        "Preview the combined audio and download the WAV file.",
      ]}
      faqs={[
        {
          question: "What is an audio joiner?",
          answer:
            "An audio joiner combines two or more separate audio files into one continuous audio file. It is useful for joining recordings, music clips, voice notes, and other audio tracks.",
        },
        {
          question: "Which audio formats are supported?",
          answer:
            "The tool accepts common audio formats such as MP3, WAV, OGG, M4A, AAC, and FLAC. Actual input support depends on the audio formats and codecs supported by your browser.",
        },
        {
          question: "What format will the joined audio use?",
          answer:
            "The combined audio is exported as a WAV file using 16-bit PCM audio at a 44.1 kHz sample rate.",
        },
        {
          question: "Can I change the order of audio files?",
          answer:
            "Yes. Use the up and down arrow controls beside each track to change the order before joining the files.",
        },
        {
          question: "Are my audio files uploaded to a server?",
          answer:
            "No. Audio decoding, joining, and WAV export happen locally in your browser. The files are not sent to a ToolsAB processing server.",
        },
        {
          question: "Is there a file size or duration limit?",
          answer:
            "The tool limits the combined audio duration to 10 minutes. Browser memory and device performance can also affect how large a project can be processed successfully.",
        },
        {
          question: "Why can't my audio file be opened?",
          answer:
            "Your browser may not support the file's audio codec, even if it recognizes the file extension. Try converting the source file to a browser-compatible format such as WAV or MP3.",
        },
      ]}
      note="Audio processing takes place in your browser. The combined audio is exported as WAV, and large recordings may use significant memory. Input format compatibility depends on your browser."
    />
  );
}
