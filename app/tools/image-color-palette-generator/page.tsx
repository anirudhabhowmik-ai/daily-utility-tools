
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ImageColorPaletteGenerator from "./ImageColorPaletteGenerator";

export const metadata: Metadata = {
  title:
    "Free Image Color Palette Generator – Extract Colors from Photos | ToolsAB",
  description:
    "Generate a color palette from any image for free. Extract dominant colors, copy HEX and RGB codes, and export CSS or JSON color palettes directly in your browser.",
  alternates: {
    canonical:
      "https://toolsab.com/tools/image-color-palette-generator",
  },
};

export default function ImageColorPaletteGeneratorPage() {
  return (
    <ToolLandingPage
      toolContent={<ImageColorPaletteGenerator />}
      title="Free Image Color Palette Generator"
      summary="Extract a beautiful color palette from any image. Upload a photograph, illustration or design to discover its dominant colors, copy HEX and RGB values, and export reusable CSS or JSON color palettes. Everything runs directly in your browser."
      highlights={[
        "Extract 3 to 12 dominant colors from an image.",
        "Automatically identify frequently occurring color groups.",
        "View HEX and RGB color codes.",
        "Copy individual colors or the complete palette.",
        "Export color palettes as CSS variables.",
        "Download palette data in JSON format.",
        "Preview your uploaded image alongside its palette.",
        "Process images locally without uploading them to a server.",
      ]}
      steps={[
        "Upload an image from your device.",
        "Wait for the browser to analyze its colors.",
        "Choose between 3 and 12 colors for your palette.",
        "Click any color to copy its HEX code.",
        "Copy all colors or export the palette as CSS or JSON.",
      ]}
      faqs={[
        {
          question: "What is an image color palette generator?",
          answer:
            "An image color palette generator analyzes an image and identifies a selection of its dominant colors. It helps designers, developers and creators find matching colors for websites, graphics and other creative projects.",
        },
        {
          question: "How many colors can I extract?",
          answer:
            "You can generate a palette containing between 3 and 12 colors.",
        },
        {
          question: "What color formats are available?",
          answer:
            "Each extracted color is displayed in HEX and RGB formats. You can also export the palette as CSS variables or JSON data.",
        },
        {
          question: "Can I copy individual color codes?",
          answer:
            "Yes. Click any color card to copy its HEX value. You can also use Copy All to copy the complete list of HEX colors.",
        },
        {
          question: "How does the generator identify dominant colors?",
          answer:
            "The tool samples a resized version of your image, groups similar RGB values and ranks those groups by their frequency. It then displays the most frequently occurring color groups.",
        },
        {
          question: "Are my images uploaded to a server?",
          answer:
            "No. Image analysis happens locally in your browser using the Canvas API. Your selected image is not uploaded to a ToolsAB server.",
        },
        {
          question: "What is the maximum image size?",
          answer:
            "The current upload limit is 20 MB. Very large images may still require additional browser memory during processing.",
        },
        {
          question: "Can I use the extracted colors in my website?",
          answer:
            "Yes. Export the palette as a CSS file to get reusable custom properties, or download the JSON file to use the color data in your own projects.",
        },
      ]}
      note="The palette is an approximate extraction based on sampled image pixels and grouped RGB values. It may not identify perceptually distinct colors as accurately as advanced clustering algorithms. Transparent pixels are excluded from the analysis."
    />
  );
}
