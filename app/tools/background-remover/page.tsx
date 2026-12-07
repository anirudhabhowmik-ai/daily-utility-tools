import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import BackgroundRemover from "./BackgroundRemover";

export const metadata: Metadata = {
  title: "AI Background Remover — Transparent PNG Online | ToolsAB",
  description: "Remove an image background with an AI model running in your browser. Download a transparent PNG; model files download from a CDN on first use.",
  alternates: { canonical: "/tools/background-remover" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<BackgroundRemover />}
    title="AI Background Remover"
    summary="Create a transparent PNG from a photo with MODNet segmentation that runs locally in your browser. The model must first download from a CDN and model host; the image itself is not uploaded for processing."
    highlights={[
      "Use a browser-based segmentation model to separate a foreground subject.",
      "Refine the AI mask with Restore and Remove brushes, undo, zoom and reset controls.",
      "Download the result as a PNG that preserves transparency.",
      "No account or image-processing server upload is required.",
      "The working image is limited to 1,024 pixels on its longest edge to control memory use.",
    ]}
    steps={[
      "Choose a JPG, PNG, WebP or other image your browser can decode, up to 12 MB.",
      "Select Remove background and allow the model files to download if this is your first use.",
      "Use Restore or Remove brushes to refine the AI mask, zoom the preview, and undo mistakes.",
      "Download the result as a transparent PNG.",
    ]}
    faqs={[
      { question: "Does the tool upload my photograph?", answer: "No. The selected photograph is processed in a browser worker. The AI library and model weights are fetched from their hosts when needed, but the photo is not sent to those hosts by this tool." },
      { question: "Why does the first run need internet access?", answer: "The browser downloads Transformers.js and the MODNet model from CDN/model hosting. Those files may be cached by your browser for later use." },
      { question: "Will it perfectly remove every background?", answer: "No. Segmentation can miss fine hair, transparent objects, shadows or subjects that blend into the background. Use Restore and Remove brushes to correct the resulting mask manually." },
      { question: "Is there a resolution limit?", answer: "Yes. To limit memory use, the image is resized to at most 1,024 pixels on its longest side before inference. The output follows that working size." },
    ]}
    note="The output is an AI-generated estimate, not a guaranteed mask. Image processing occurs locally after model download; browser cache behavior and network access depend on your device and browser."
  />;
}
