import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import Mp4ToMp3Converter from "./Mp4ToMp3Converter";

export const metadata: Metadata = {
  title: "MP4 to MP3 Converter Online — Extract Audio | ToolsAB",
  description: "Convert a local MP4 video to a genuine MP3 in your browser. Choose audio bitrate, preview the result and download without uploading your video.",
  alternates: { canonical: "/tools/mp4-to-mp3-converter" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<Mp4ToMp3Converter />}
    title="MP4 to MP3 Converter"
    summary="Extract the audio track from a short MP4 and encode it as an MP3 in your browser. Choose the output bitrate, preview the converted audio and save the MP3 without sending your video to a processing server."
    highlights={[
      "Create a real MP3 file with a selectable 128–320 kbps bitrate.",
      "Extract audio locally from browser-supported MP4 video and audio codecs.",
      "Preview and download the result with an accurate MP3 file type.",
      "Keep your selected video on your device; only the encoder library is fetched from a CDN.",
    ]}
    steps={[
      "Choose an MP4 video up to 100 MB.",
      "Choose an MP3 bitrate to balance file size and audio quality.",
      "Select Convert to MP3 and keep the page open while the video is decoded and encoded locally.",
      "Preview the audio and download the finished MP3 file.",
    ]}
    faqs={[
      { question: "Does this create an actual MP3?", answer: "Yes. The tool encodes the extracted audio as MPEG Layer III and downloads it with an audio/mpeg type and .mp3 extension." },
      { question: "Is my video uploaded?", answer: "No. The video is decoded in your browser. The MP3 encoder script is fetched from jsDelivr on first use, but your selected video is not sent to that CDN or a ToolsAB processing server." },
      { question: "Why does the video play while converting?", answer: "The browser decodes the MP4 audio as the local video plays. The audio is muted during capture; keep this page open until extraction and MP3 encoding finish." },
      { question: "Which files and codecs are supported?", answer: "The browser must support the MP4 container and its video/audio codecs. This tool accepts videos up to 100 MB and 3 minutes; unsupported codecs or silent/no-audio clips show an error." },
    ]}
    note="The MP3 encoder is fetched from jsDelivr the first time you convert. Video decoding, audio extraction and MP3 encoding happen in the browser; keep the tab open. Browser codec support varies, and this tool is limited to 100 MB and 3 minutes."
  />;
}
