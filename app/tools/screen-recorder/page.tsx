import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ScreenRecorder from "./ScreenRecorder";

export const metadata: Metadata = {
  title: "Screen Recorder Online — Save Browser-Supported Capture | ToolsAB",
  description: "Capture a screen, application window or tab in your browser and download the format its MediaRecorder API supports. No screen recording is uploaded.",
  alternates: { canonical: "/tools/screen-recorder" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<ScreenRecorder />}
    title="Screen Recorder"
    summary="Capture a screen, window or browser tab after granting the browser permission. Preview the recording and download it in the actual format reported by your browser."
    highlights={[
      "Use the browser's screen-sharing permission dialog to choose a display, window or tab.",
      "Choose standard or high recording bitrate, and pause and resume as needed.",
      "Request system audio when the browser and chosen source support it.",
      "Review the recorded clip before downloading.",
      "The recording is created in the browser and is not uploaded by this tool.",
    ]}
    steps={[
      "Choose standard or high quality and whether to request system audio.",
      "Press Choose screen and record, then select what you want to share in the browser prompt.",
      "Pause or resume while recording, then stop from this page or stop sharing from the browser's control.",
      "Preview and download the recording using the detected format label.",
    ]}
    faqs={[
      { question: "Will this always create an MP4 file?", answer: "No. This tool selects a WebM MediaRecorder format and reports the resulting MIME type. Browsers do not all support MP4 recording, and the tool does not rename WebM to MP4." },
      { question: "Can I record system audio?", answer: "The tool requests audio if you enable the option, but browser, operating-system and selected-source support varies. Some browsers may offer tab audio only or no audio." },
      { question: "Why must I allow screen sharing?", answer: "The browser requires an explicit user permission to capture a screen, window or tab. Capture also requires a secure context such as HTTPS or localhost." },
      { question: "Is there a recording duration limit?", answer: "There is no fixed time limit imposed by this page, but recordings are buffered in browser memory until you stop. Long captures can use substantial memory; keep them short and check available storage." },
    ]}
    note="Feature support and output MIME type depend on your browser. Screen capture needs permission and HTTPS/localhost; keep this page open while recording. A browser may not include audio even when requested."
  />;
}
