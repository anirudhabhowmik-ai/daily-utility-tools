import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageColorPicker from "./ImageColorPicker";

export const metadata: Metadata = {
  title: "Image Color Picker | Sample HEX, RGB and HSL Colors | ToolsAB",
  description: "Pick image pixels for HEX, RGB and HSL values, collect up to 32 unique samples and export them as CSS variables. Sampling happens in your browser.",
  alternates: { canonical: "/tools/image-color-picker" },
};

export default function Page() {
  const summary = "Sample exact image pixels to read HEX, RGB and HSL values, build a deduplicated palette of up to 32 colors and export CSS custom properties.";
  return <ToolLandingPage toolContent={<ImageColorPicker />} title="Image Color Picker" category="AI & Image Tools" summary={summary}
    highlights={["Click individual pixels to sample exact colors locally.", "Read HEX, RGB and HSL values and copy HEX.", "Collect up to 32 unique colors in a reusable palette.", "Export the palette as CSS custom properties."]}
    steps={["Choose an image file.", "Click pixels to add their colors to the palette.", "Review the current sample or click a palette swatch to select it.", "Export CSS variables or clear the palette when finished."]}
    faqs={[
      { question: "Why does the color change when I click nearby pixels?", answer: "Photographs often contain subtle pixel-to-pixel color variations. Click the exact pixel you want to sample." },
      { question: "Can I sample a color without uploading the image?", answer: "Yes. The image is opened and sampled locally in your browser; the tool does not upload it to an image-processing service." },
    ]}
    note="Display appearance can vary with screen calibration and browser color management. The displayed values represent the pixel data read from the image." />;
}
