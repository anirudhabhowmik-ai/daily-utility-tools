import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import GifCompressor from "./GifCompressor";

export const metadata: Metadata = {
  title: "Animated GIF Compressor | Reduce GIF Size in Your Browser | ToolsAB",
  description: "Re-encode animated GIFs with adjustable color palette, dimensions and frame rate. Preview and download the result when your browser supports WebCodecs.",
  alternates: { canonical: "/tools/gif-compressor" },
};

export default function Page() {
  const summary = "Re-encode an animated GIF with a color palette, maximum dimensions and output frame-rate controls. The browser reports output size and any size increase.";
  return <ToolLandingPage toolContent={<GifCompressor />} title="GIF Compressor" category="AI & Image Tools" summary={summary}
    highlights={["Choose 32, 64, 128 or 256 palette colors.", "Set a maximum longest-edge dimension and output frame rate.", "Watch frame-processing progress and review the new frame count.", "Compare output file size, preview and download the encoded animation."]}
    steps={["Choose an animated GIF up to 50 MB.", "Set a maximum dimension, palette quality and frame-rate ceiling.", "Start processing; lower frame rates merge frame display times.", "Review the animation and size comparison, then download the result."]}
    faqs={[
      { question: "Why might GIF compression not work in my browser?", answer: "Frame decoding requires the WebCodecs ImageDecoder API, which is not available in every browser. The tool reports when support is missing." },
      { question: "Will the compressed GIF look identical?", answer: "Not necessarily. A smaller palette and dimensions can change colors and detail. Preview the animation before using the exported file." },
    ]}
    note="This browser workflow supports animations up to 300 frames and requires WebCodecs ImageDecoder. Output loops continuously; re-encoding can increase size and may slightly alter frame timing or color." />;
}
