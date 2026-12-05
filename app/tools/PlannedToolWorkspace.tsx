"use client";

import dynamic from "next/dynamic";

const ImageTools = dynamic(() => import("./tool-workspaces/ImageTools"), {
  loading: () => <p className="suite-muted">Loading the image workspace…</p>,
});
const TextTools = dynamic(() => import("./tool-workspaces/TextTools"), {
  loading: () => <p className="suite-muted">Loading the text workspace…</p>,
});
const DeveloperTools = dynamic(() => import("./tool-workspaces/DeveloperTools"), {
  loading: () => <p className="suite-muted">Loading the developer workspace…</p>,
});
const EverydayTools = dynamic(() => import("./tool-workspaces/EverydayTools"), {
  loading: () => <p className="suite-muted">Loading the everyday workspace…</p>,
});

type ImageToolName =
  | "Image Resizer" | "Image Compressor" | "Image Cropper" | "Passport Photo Maker"
  | "Image Color Picker" | "Image to Base64" | "Image Converter" | "Photo Editor"
  | "Image Rotator" | "Watermark Image" | "GIF Compressor" | "Photo Collage Maker";
type TextToolName =
  | "Lorem Ipsum Generator" | "Random Name Generator" | "Markdown to HTML"
  | "Remove Duplicate Lines" | "Random Quote Generator" | "Case Converter" | "Morse Code Translator";
type DeveloperToolName =
  | "JSON Formatter" | "Regex Tester" | "XML Formatter" | "Base64 Decoder" | "Base64 Encoder"
  | "UUID Generator" | "JSON Validator" | "URL Encoder/Decoder" | "YAML to JSON"
  | "SQL Formatter" | "CSS Minifier" | "HTML Formatter" | "JSON to CSV";
type EverydayToolName =
  | "Dice Roller" | "Random Decision Maker" | "Coin Flip"
  | "Random Team Generator" | "Online Alarm Clock";

const imageTools = new Set<ImageToolName>([
  "Image Resizer", "Image Compressor", "Image Cropper", "Passport Photo Maker",
  "Image Color Picker", "Image to Base64", "Image Converter", "Photo Editor",
  "Image Rotator", "Watermark Image", "GIF Compressor", "Photo Collage Maker",
]);
const textTools = new Set<TextToolName>([
  "Lorem Ipsum Generator", "Random Name Generator", "Markdown to HTML",
  "Remove Duplicate Lines", "Random Quote Generator", "Case Converter", "Morse Code Translator",
]);
const developerTools = new Set<DeveloperToolName>([
  "JSON Formatter", "Regex Tester", "XML Formatter", "Base64 Decoder", "Base64 Encoder",
  "UUID Generator", "JSON Validator", "URL Encoder/Decoder", "YAML to JSON",
  "SQL Formatter", "CSS Minifier", "HTML Formatter", "JSON to CSV",
]);
const everydayTools = new Set<EverydayToolName>([
  "Dice Roller", "Random Decision Maker", "Coin Flip",
  "Random Team Generator", "Online Alarm Clock",
]);

export default function PlannedToolWorkspace({ toolName }: { toolName: string }) {
  if (imageTools.has(toolName as ImageToolName)) return <ImageTools toolName={toolName as ImageToolName} />;
  if (textTools.has(toolName as TextToolName)) return <TextTools toolName={toolName as TextToolName} />;
  if (developerTools.has(toolName as DeveloperToolName)) return <DeveloperTools toolName={toolName as DeveloperToolName} />;
  if (everydayTools.has(toolName as EverydayToolName)) return <EverydayTools toolName={toolName as EverydayToolName} />;
  return <p role="alert">This tool workspace could not be loaded.</p>;
}
