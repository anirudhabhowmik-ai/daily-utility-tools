
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import PhotoToGif from "./PhotoToGif";

export const metadata: Metadata = {
  title: "Photo to GIF Maker - Animate Pictures Online Free | ToolsAB",
  description:
    "Turn a photo into an animated GIF online for free. Choose from zoom, shake, spin, glitch, neon, retro and other animation templates. No signup required.",
  alternates: {
    canonical: "/tools/photo-to-gif",
  },
  openGraph: {
    title: "Photo to GIF Maker - Animate Pictures Online Free | ToolsAB",
    description:
      "Upload a picture, choose an animation template and create a downloadable GIF directly in your browser.",
    url: "/tools/photo-to-gif",
    siteName: "ToolsAB",
    type: "website",
  },
};

export default function PhotoToGifPage() {
  return (
    <ToolLandingPage
      toolContent={<PhotoToGif />}
      title="Free Photo to GIF Maker Online"
      summary="Turn an ordinary picture into an animated GIF with ready-made effects. Upload a photo, select an animation style such as Zoom In, Shake, Spin, Neon Glow or Retro Film, and create a GIF you can download and share. The tool processes your image directly in your browser, without requiring an account or uploading your photo to a processing server."
      highlights={[
        "16 ready-made animation templates for different visual styles",
        "Create GIF animations from a single JPG, PNG or WebP photo",
        "Choose between standard and high-colour output settings",
        "Preview the selected animation before generating your GIF",
        "Download your finished animation as a GIF file",
        "Browser-based processing with no account or AI API required",
      ]}
      steps={[
        "Upload a photo from your device. The tool accepts JPG, PNG and WebP images up to 15 MB.",
        "Browse the animation templates and select the effect you want to apply to your picture.",
        "Choose Standard or High quality depending on your preference for file size and colour detail.",
        "Click Create animated GIF and allow the browser to render the animation frames.",
        "Preview the finished GIF and download it to your device.",
      ]}
      faqs={[
        {
          question: "How do I turn a photo into a GIF?",
          answer:
            "Upload a picture, choose one of the available animation templates and click Create animated GIF. The tool creates multiple frames from your photo and combines them into an animated GIF that you can download.",
        },
        {
          question: "Can I create a GIF from just one photo?",
          answer:
            "Yes. You only need one image. The selected animation effect changes the position, size, rotation or visual appearance of the picture across multiple frames to create movement.",
        },
        {
          question: "Which photo formats are supported?",
          answer:
            "You can upload JPG, JPEG, PNG and WebP images. The maximum supported file size is 15 MB.",
        },
        {
          question: "Can I make a photo zoom, shake or spin?",
          answer:
            "Yes. The available templates include Zoom In, Zoom Out, Shake, Bounce, Swing and Spin, along with visual styles such as Glitch, Neon Glow, VHS and Retro Film.",
        },
        {
          question: "Does this tool create realistic movement in a person's face or body?",
          answer:
            "No. This version animates the uploaded picture using visual effects and transformations. It does not generate new facial expressions, walking movements or realistic body motion.",
        },
        {
          question: "Do I need to install software?",
          answer:
            "No. The tool works in a modern web browser. You can upload a photo, create the GIF and download it without installing a separate application.",
        },
        {
          question: "Is my photo uploaded to a server?",
          answer:
            "The animation is generated locally in your browser. Your photo does not need to be sent to a ToolsAB processing server to create the GIF.",
        },
        {
          question: "Why does my GIF look different from the original photo?",
          answer:
            "GIF files support a maximum of 256 colours in each frame. Photographs contain many more colour variations, so some colour or detail differences can occur in the exported animation.",
        },
        {
          question: "Why is GIF generation taking some time?",
          answer:
            "The browser has to render and encode multiple frames. Large images and the High quality setting can require more processing time, especially on older devices.",
        },
        {
          question: "Can I use the generated GIF on social media?",
          answer:
            "You can download the GIF and use it wherever the platform supports animated GIF files. Some social platforms may convert GIFs into another video format when you upload them.",
        },
      ]}
      note="This tool creates traditional frame-based animations from a single photo. It does not use generative AI to invent new movements. GIF is a limited-colour format, so the exported result may differ slightly from the original image."
    />
  );
}
