
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import MuteVideo from "./MuteVideo";

export const metadata: Metadata = {
  title: "Mute Video Online Free – Remove Audio from Video | ToolsAB",
  description:
    "Remove sound from videos online for free. Create a silent WebM video directly in your browser without uploading files or installing software.",
  alternates: {
    canonical: "https://toolsab.com/tools/mute-video",
  },
};

export default function MuteVideoPage() {
  return (
    <ToolLandingPage
      toolContent={<MuteVideo />}
      title="Mute Video Online"
      summary="Remove unwanted sound from a video and create a silent copy. Preview your video, process it in your browser and download the muted result without uploading your original file."
      highlights={[
        "Remove all audio from a video",
        "Create a silent WebM video",
        "Browser-based local processing",
        "Preview the original and processed video",
        "No account or software installation required",
        "Free online video muting tool",
      ]}
      steps={[
        "Upload a video from your device.",
        "Preview the original video.",
        "Click Remove Audio to start processing.",
        "Wait for the recording to finish.",
        "Preview and download your silent WebM video.",
      ]}
      faqs={[
        {
          question: "How do I remove sound from a video?",
          answer:
            "Upload your video and click Remove Audio. The tool captures the video track without including its audio track, then creates a silent WebM file.",
        },
        {
          question: "Is my video uploaded to a server?",
          answer:
            "No. The video is processed locally in your browser using native browser media APIs.",
        },
        {
          question: "Can I download the muted video as MP4?",
          answer:
            "This browser-native version exports WebM. It does not directly export MP4.",
        },
        {
          question: "Why does processing take so long?",
          answer:
            "The browser records the video while it plays. Processing therefore takes approximately as long as the original video.",
        },
        {
          question: "Does the tool change my original video?",
          answer:
            "No. Your original file remains unchanged. The tool creates a separate silent video for download.",
        },
        {
          question: "Which browsers are supported?",
          answer:
            "Recent versions of browsers such as Chrome and Edge generally support the required media APIs. Support can vary by browser, operating system and video format.",
        },
      ]}
      note="This tool currently supports videos up to 250 MB and 10 minutes. Output is WebM, and processing requires the browser tab to remain open."
    />
  );
}
