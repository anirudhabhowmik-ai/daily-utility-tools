
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RotateVideo from "./RotateVideo";

export const metadata: Metadata = {
  title: "Rotate Video Online Free – Rotate MP4, MOV & WebM | ToolsAB",
  description:
    "Rotate videos online by 90, 180 or 270 degrees. Preview and export rotated videos as MP4 directly in your browser without uploading them to a server.",
  alternates: {
    canonical: "https://toolsab.com/tools/rotate-video",
  },
};

export default function RotateVideoPage() {
  return (
    <ToolLandingPage
      toolContent={<RotateVideo />}
      title="Free Online Video Rotator"
      summary="Rotate videos clockwise or counterclockwise by 90, 180 or 270 degrees. Preview your video and export the corrected MP4 file using browser-based processing."
      highlights={[
        "Rotate videos by 90°, 180° or 270°.",
        "Preview the original and rotated video.",
        "Export videos in MP4 format.",
        "Preserve audio while rotating the video.",
        "Process videos locally in your browser.",
        "No account or API key required.",
      ]}
      steps={[
        "Select a video file from your device.",
        "Choose 90°, 180° or 270° rotation.",
        "Click Rotate Video and wait for processing.",
        "Preview the converted video.",
        "Download your rotated MP4 file.",
      ]}
      faqs={[
        {
          question: "Can I rotate a video by 90 degrees?",
          answer:
            "Yes. You can rotate a video 90 degrees clockwise or 270 degrees clockwise, which turns it 90 degrees counterclockwise.",
        },
        {
          question: "Can I rotate a video by 180 degrees?",
          answer:
            "Yes. Select the 180-degree option to turn your video upside down.",
        },
        {
          question: "Does rotating a video remove its audio?",
          answer:
            "No. The tool also converts the audio to AAC when exporting the MP4 file, so compatible audio is retained.",
        },
        {
          question: "Which output format does the tool support?",
          answer:
            "The converted video is exported as MP4 using H.264 video and AAC audio encoding.",
        },
        {
          question: "Are my videos uploaded to a server?",
          answer:
            "No. Video conversion runs in your browser using FFmpeg WebAssembly. The FFmpeg processing engine must be downloaded when first used.",
        },
        {
          question: "Why can video rotation take a long time?",
          answer:
            "Video conversion depends on file size, video duration, resolution and your device's processing capability. Large videos can require significant memory and processing time.",
        },
      ]}
      note="Video processing runs locally in your browser using FFmpeg WebAssembly. The processing engine is downloaded on first use. Large videos may require substantial memory; keep this page open during conversion."
    />
  );
}
