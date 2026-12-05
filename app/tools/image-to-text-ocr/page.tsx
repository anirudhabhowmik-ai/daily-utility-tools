import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageToTextOcr from "./ImageToTextOcr";

export const metadata: Metadata = {
  title: "Image to Text OCR — Read Printed Text in Your Browser | ToolsAB",
  description: "Recognize a short printed text line in an image with a browser-based OCR model. Model files download from a CDN; your image stays on your device.",
  alternates: { canonical: "/tools/image-to-text-ocr" },
};

export default function Page() {
  return <ToolLandingPage
    toolContent={<ImageToTextOcr />}
    title="Image to Text OCR"
    summary="Recognize a short printed line from a locally selected image. A Transformers.js OCR model runs in a browser worker after its library and model files have been downloaded."
    highlights={[
      "Adjust the vertical crop and contrast to focus OCR on a printed text line.",
      "Edit, copy or download the recognized text.",
      "Run OCR on your device instead of uploading the photo to a processing server.",
      "Download the model from CDN/model hosting on first use; network access is required.",
    ]}
    steps={[
      "Choose a clear image up to 12 MB with a short, printed text line.",
      "Adjust the crop top, crop height and contrast to focus on the text.",
      "Select Recognize printed text and allow the model to load on first use.",
      "Review the editable result, correct recognition mistakes, then copy or download it.",
    ]}
    faqs={[
      { question: "Can this OCR tool read a full scanned page?", answer: "This version uses a printed-text line model and is intended for short text in a crop. It is not a full-page document layout or multi-column OCR engine." },
      { question: "Can it read handwriting?", answer: "No. The selected model is intended for printed text. Handwriting, unusual fonts, curved text and low-resolution images may not be recognized accurately." },
      { question: "Is the image sent to an AI service?", answer: "No. The image is prepared locally and passed to a browser worker. The Transformers.js library and model weights are downloaded from their hosts, but this page does not upload the selected image." },
      { question: "Why does first use take a while?", answer: "The browser must download the model before inference. Download size, network speed, available memory and device performance affect startup and recognition time." },
    ]}
    note="OCR can misread punctuation, accents and similar characters, so verify important text against the source. This tool focuses on short printed lines; first use needs network access for the CDN library and model download."
  />;
}
