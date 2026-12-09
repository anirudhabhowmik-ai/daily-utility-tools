
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import PlaceholderImageGenerator from "./PlaceholderImageGenerator";

export const metadata: Metadata = {
  title:
    "Free Placeholder Image Generator – Create Custom Images Online | ToolsAB",
  description:
    "Create custom placeholder images online with adjustable dimensions, text, colors, and gradients. Download your images in PNG, JPEG, or WebP format for free.",
  alternates: {
    canonical: "/tools/placeholder-image-generator",
  },
};

export default function PlaceholderImageGeneratorPage() {
  return (
    <ToolLandingPage
      toolContent={<PlaceholderImageGenerator />}
      title="Free Placeholder Image Generator"
      summary="Generate custom placeholder images for websites, wireframes, prototypes, and design projects. Choose your dimensions, customize colors and text, preview your image, and download it in PNG, JPEG, or WebP format."
      highlights={[
        "Generate custom placeholder images directly in your browser.",
        "Set custom image width and height in pixels.",
        "Choose from popular image dimension presets.",
        "Customize placeholder text and font size.",
        "Choose solid or gradient backgrounds.",
        "Customize background and text colors.",
        "Show or hide image dimensions on the image.",
        "Preview your image while editing.",
        "Download images in PNG format.",
        "Export images as JPEG or WebP.",
        "Adjust image quality for JPEG and WebP.",
        "Copy the generated PNG data URL.",
        "No account or registration required.",
        "No backend or external image service required.",
      ]}
      steps={[
        "Choose a ready-made image size or enter custom dimensions.",
        "Enter the text you want displayed on your placeholder image.",
        "Adjust the font size.",
        "Select a solid background or gradient background.",
        "Choose your background and text colors.",
        "Enable or disable the displayed image dimensions.",
        "Select PNG, JPEG, or WebP as your output format.",
        "Adjust image quality when using JPEG or WebP.",
        "Review the live preview.",
        "Download your generated placeholder image.",
      ]}
      faqs={[
        {
          question: "What is a placeholder image?",
          answer:
            "A placeholder image is a temporary graphic used in place of a final image during website development, app design, wireframing, prototyping, and layout testing.",
        },
        {
          question: "How do I create a placeholder image?",
          answer:
            "Choose an image size, customize the text and colors, select a background style, and download your generated image in your preferred format.",
        },
        {
          question: "Can I create custom image dimensions?",
          answer:
            "Yes. You can enter your own width and height in pixels or choose from common presets such as square, landscape, HD, portrait, and social media sizes.",
        },
        {
          question: "Which image formats are supported?",
          answer:
            "You can download generated images in PNG, JPEG, and WebP formats.",
        },
        {
          question: "Can I change the background color?",
          answer:
            "Yes. You can select a custom solid background color or create a gradient using two colors.",
        },
        {
          question: "Can I add custom text to my placeholder?",
          answer:
            "Yes. You can enter custom text, adjust its font size, and choose its color. You can also display the image dimensions.",
        },
        {
          question: "Is the placeholder image generator free?",
          answer:
            "Yes. The tool is free to use and does not require registration.",
        },
        {
          question: "Are my images uploaded to a server?",
          answer:
            "No. Image generation takes place locally in your browser using the Canvas API. The tool does not upload your generated image to a server.",
        },
        {
          question: "What is the maximum image size?",
          answer:
            "This tool supports dimensions up to 4096 pixels per side, with a maximum total image area of 16 million pixels. Browser memory limitations may also affect very large images.",
        },
        {
          question: "Can I use placeholder images in website designs?",
          answer:
            "Yes. You can use downloaded placeholder images in website mockups, development projects, wireframes, presentations, and other design workflows.",
        },
      ]}
      note="Images are generated locally in your browser. The maximum supported dimensions are 4096 × 4096 pixels, subject to a 16-megapixel total area limit. JPEG and WebP output quality can be adjusted before downloading."
    />
  );
}
