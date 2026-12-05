import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import Mp3Cutter from "./Mp3Cutter";

export const metadata: Metadata = {
  title: "MP3 Cutter Online — Trim and Download MP3 Audio | ToolsAB",
  description: "Cut an MP3 online in your browser. Set precise start and end points, preview the selection, choose MP3 bitrate and download the trimmed MP3.",
  alternates: { canonical: "/tools/mp3-cutter" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<Mp3Cutter />}
    title="MP3 Cutter"
    summary="Trim an MP3 by setting start and end times, previewing the selection and exporting it as a new MP3. Audio decoding and encoding happen locally in your browser."
    highlights={[
      "Trim with start and end sliders measured to hundredths of a second.",
      "Preview the selected segment before creating your file.",
      "Export an actual MP3 at a selectable 128–320 kbps bitrate.",
      "Keep the source audio on your device; the encoder library loads from a CDN.",
    ]}
    steps={[
      "Choose an MP3 file under 30 MB and 10 minutes.",
      "Wait for the browser to decode the audio.",
      "Adjust the start and end sliders, then preview your selection.",
      "Choose MP3 quality, export the trimmed clip and download the .mp3 file.",
    ]}
    faqs={[
      { question: "Does this export a real MP3?", answer: "Yes. The selected audio is encoded as MPEG Layer III with an audio/mpeg content type and .mp3 download extension." },
      { question: "Is my audio uploaded?", answer: "No. Your audio is decoded, trimmed and encoded in your browser. The MP3 encoder script is fetched from jsDelivr on first use; your audio file is not sent to the CDN." },
      { question: "How do I set the cut points?", answer: "Use the start and end sliders to select the portion you want. Preview the selection before exporting; the resulting MP3 contains only that interval." },
      { question: "What are the file limits?", answer: "This tool accepts MP3 files up to 30 MB and 10 minutes. Decoding depends on browser audio support and available device memory." },
    ]}
    note="The first export downloads the MP3 encoder script from jsDelivr. The source audio remains in your browser, but decoding longer files can use substantial device memory; uploads are limited to 30 MB and 10 minutes."
  />;
}
