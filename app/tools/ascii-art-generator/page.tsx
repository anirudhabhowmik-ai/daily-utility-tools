import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import AsciiArtGenerator from "./AsciiArtGenerator";

export const metadata: Metadata = {
  title: "ASCII Art Generator from Image or Text | ToolsAB",
  description: "Create ASCII art from an image or short text with adjustable width, brightness characters, and inverted shading. Preview, copy, or download the result in your browser.",
  alternates: { canonical: "/tools/ascii-art-generator" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<AsciiArtGenerator />} title="ASCII Art Generator" category="Creative Tools" summary="Convert an image or short text into monospaced ASCII art by mapping pixel brightness to a character ramp. Adjust output width and shading, then copy or download the result as plain text." highlights={["Turn supported images or text into character-based art in your browser.", "Adjust output width and the dark-to-light character ramp.", "Reverse the shading for different backgrounds.", "Copy the preview or save it as a text file."]} steps={["Choose image-to-ASCII or text-to-ASCII mode.", "Select an image under 20 MB or enter text up to 2,000 characters and 40 lines.", "Set the character width and brightness ramp.", "Generate, inspect, and copy or download the art."]} faqs={[{ question: "Why does my ASCII art look stretched?", answer: "Text characters are taller than they are wide. The generator compensates for that shape, but results can still vary between fonts and editors." }, { question: "Are my images or text uploaded?", answer: "No. Image sampling and text rasterization happen locally in your browser; the tool does not send them to a server." }]} note="Very detailed images may need a wider output to preserve recognizable shapes. Use a monospace font when viewing or pasting the result." />;
}
