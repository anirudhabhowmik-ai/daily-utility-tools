import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import VideoCompressor from "./VideoCompressor";

export const metadata: Metadata = {
  title: "Video Compressor — Re-encode Video in Your Browser | ToolsAB",
  description: "Resize and re-encode a short local video with browser media APIs. Download the actual supported MP4 or WebM format; no video upload or format mislabeling.",
  alternates: { canonical: "/tools/video-compressor" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<VideoCompressor />}
    title="Browser Video Compressor"
    summary="Reduce video dimensions and encode at a chosen bitrate using browser capture APIs. The tool reports the actual output MIME type; it never renames a WebM file to MP4."
    highlights={[
      "Adjust output scale and video bitrate before encoding.",
      "Optionally include the source video's audio track when the browser exposes it.",
      "Preview and download the re-encoded file in the format actually produced.",
      "Keep the source video local to your browser instead of uploading it.",
    ]}
    steps={[
      "Choose a browser-decodable video up to 200 MB and 5 minutes.",
      "Set output dimensions, bitrate and whether to include audio.",
      "Run compression and wait while the video plays and is re-encoded in real time.",
      "Review the reported MIME type and file size, then download the result.",
    ]}
    faqs={[
      { question: "Does this always export MP4?", answer: "No. The tool checks MediaRecorder support and uses a supported MP4 or WebM MIME type. If your browser can encode only WebM, the output is a WebM file with a .webm filename." },
      { question: "Will the compressed file always be smaller?", answer: "No. The result depends on the source bitrate, dimensions, chosen bitrate and browser encoder. A re-encoded file can be larger than its source." },
      { question: "Is the video uploaded?", answer: "No. Decoding, scaling and re-encoding happen in your browser. The browser plays the clip during encoding to capture its video and optional audio." },
      { question: "Why does it take as long as the video duration?", answer: "This browser-native approach plays each frame and records it in real time; it does not use a server-side transcoder or a background file encoder." },
    ]}
    note="This tool requires browser video decoding, HTML video capture, canvas capture and MediaRecorder support. Output format, audio capture and performance vary by browser/device. Limit is 200 MB and five minutes; encoding can take real time and may increase file size."
  />;
}
