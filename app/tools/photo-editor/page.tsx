import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import PhotoEditor from "./PhotoEditor";

export const metadata: Metadata = {
  title: "Online Photo Editor | Adjust Brightness, Color and Sharpness | ToolsAB",
  description: "Preview non-destructive photo adjustments, start from warm, vivid or monochrome looks, then export a separate copy with optional sharpening.",
  alternates: { canonical: "/tools/photo-editor" },
};

export default function Page() {
  const summary = "Preview non-destructive brightness, contrast, saturation and tint adjustments with original, vivid, warm and monochrome starting looks; sharpening is applied at export.";
  return <ToolLandingPage toolContent={<PhotoEditor />} title="Photo Editor" category="AI & Image Tools" summary={summary}
    highlights={["Preview brightness, contrast, saturation and tint changes live.", "Start from original, vivid, warm or monochrome looks.", "Compare the adjusted preview with the unchanged source.", "Apply sharpening at export and save a separate PNG, JPEG or WebP copy."]}
    steps={["Choose a photo from your device.", "Select a starting look or adjust the sliders.", "Compare the live preview with the source and choose an export format.", "Export, inspect the full-size copy and download it if satisfied."]}
    faqs={[
      { question: "Does editing change my original photo?", answer: "No. The editor creates a separate downloadable image and does not overwrite your source file." },
      { question: "What does sharpening do?", answer: "Sharpening emphasizes local contrast around edges. Strong settings may create halos or other artifacts, so inspect the exported preview." },
    ]}
    note="Preview filters are non-destructive and the original file is never replaced. Sharpening is applied during export only; color appearance can vary by display." />;
}
