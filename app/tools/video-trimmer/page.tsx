
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import VideoTrimmer from "./VideoTrimmer";

export const metadata: Metadata = {
  title: "Free Video Trimmer Online – Cut and Trim Videos | ToolsAB",
  description:
    "Trim videos online by choosing start and end times. Cut unwanted sections, preview your selected clip, and export an MP4 directly in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/video-trimmer",
  },
};

export default function VideoTrimmerPage() {
  return (
    <ToolLandingPage
      toolContent={<VideoTrimmer />}
      title="Free Online Video Trimmer"
      summary="Cut and trim videos by selecting the exact start and end times. Preview your video, create a shorter clip, and download it as an MP4 file."
      highlights={[
        "Trim videos by entering start and end times",
        "Preview the original video before trimming",
        "Export the selected section as MP4",
        "Preserve the audio track when available",
        "Process videos locally in your browser",
      ]}
      steps={[
        "Upload a video from your device.",
        "Enter the start time and end time in seconds.",
        "Check the selected clip duration.",
        "Click Trim Video and wait for processing to finish.",
        "Preview and download your trimmed MP4 video.",
      ]}
      faqs={[
        {
          question: "How can I trim a video online?",
          answer:
            "Upload your video, enter the start and end times, and click Trim Video. The selected section is processed in your browser and exported as an MP4 file.",
        },
        {
          question: "Can I trim a video without installing software?",
          answer:
            "Yes. This tool works in a modern browser. It downloads the FFmpeg processing engine when needed but does not require a separate video-editing application.",
        },
        {
          question: "Will the trimmed video keep its audio?",
          answer:
            "The tool preserves the audio track when the source video contains a supported audio stream.",
        },
        {
          question: "Which format does the tool export?",
          answer:
            "The trimmed video is exported as an MP4 file using H.264 video and AAC audio encoding.",
        },
        {
          question: "Are my videos uploaded?",
          answer:
            "No. Video processing runs locally in your browser using FFmpeg.wasm. Your video is not uploaded to a ToolsAB server.",
        },
        {
          question: "Why does trimming take time?",
          answer:
            "The selected video section is re-encoded. Processing time depends on video length, resolution, file size, and your device's available processing power.",
        },
      ]}
      note="For best results, use an up-to-date desktop browser and a reasonably sized video. Processing large or high-resolution videos may require substantial memory. Keep the page open until the export is complete."
    />
  );
}
