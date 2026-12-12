
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import VideoSpeedChanger from "./VideoSpeedChanger";

export const metadata: Metadata = {
  title: "Free Video Speed Changer Online – Speed Up or Slow Down Videos | ToolsAB",
  description:
    "Change video playback speed online. Make videos faster or slower from 0.5x to 2x, adjust audio speed, and download the processed MP4 directly in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/video-speed-changer",
  },
};

export default function VideoSpeedChangerPage() {
  return (
    <ToolLandingPage
      toolContent={<VideoSpeedChanger />}
      title="Free Online Video Speed Changer"
      summary="Speed up or slow down your videos directly in your browser. Choose a playback speed, preview the result, and export your adjusted video as an MP4 file."
      highlights={[
        "Adjust video speed from 0.5x to 2x",
        "Speed changes are applied to video and audio",
        "Preview the original and processed videos",
        "Download the result as an MP4 file",
        "Browser-based processing without uploading videos to a ToolsAB server",
      ]}
      steps={[
        "Select a video file from your device.",
        "Choose a playback speed, from 0.5x slow motion to 2x fast motion.",
        "Click Change Video Speed and wait for processing to finish.",
        "Preview your processed video and download the MP4 file.",
      ]}
      faqs={[
        {
          question: "Can I speed up a video online?",
          answer:
            "Yes. Upload a video, select a speed such as 1.5x or 2x, and process it in your browser. You can then download the result as an MP4 file.",
        },
        {
          question: "Can I slow down a video?",
          answer:
            "Yes. Choose 0.5x or 0.75x to create a slower version of your video.",
        },
        {
          question: "Does changing speed affect the audio?",
          answer:
            "Yes. The audio is adjusted along with the video. Changing speed also changes audio pitch; this tool does not currently preserve the original pitch.",
        },
        {
          question: "Are my videos uploaded to a server?",
          answer:
            "No. Video processing runs locally in your browser using FFmpeg.wasm. The FFmpeg processing engine is downloaded when you first use the tool.",
        },
        {
          question: "Which video formats are supported?",
          answer:
            "Support depends on the codecs in your input video and the browser processing engine. The processed output is exported as MP4.",
        },
        {
          question: "Why is video processing taking a long time?",
          answer:
            "Video encoding uses your device's processor and memory. Large videos, high resolutions, and slower devices can take longer to process.",
        },
      ]}
      note="For best results, use a recent desktop browser and a reasonably sized video. Processing large videos can consume substantial memory. Keep this page open until the export is complete."
    />
  );
}
