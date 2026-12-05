import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import PassportPhotoMaker from "./PassportPhotoMaker";

export const metadata: Metadata = {
  title: "Passport Photo Maker | Crop and Prepare ID Photos Online | ToolsAB",
  description: "Prepare a centered ID photo at common proportions and nominal print resolutions, then create a configurable multi-copy sheet with gutters and background.",
  alternates: { canonical: "/tools/passport-photo-maker" },
};

export default function Page() {
  const summary = "Center-crop a portrait to common passport-photo proportions, set a nominal print resolution and background, and arrange multiple copies on a configurable sheet.";
  return <ToolLandingPage toolContent={<PassportPhotoMaker />} title="Passport Photo Maker" category="AI & Image Tools" summary={summary}
    highlights={["Choose 35 × 45 mm, 2 × 2 in or 50 × 50 mm proportions.", "Set nominal 150, 300 or 600 DPI pixel dimensions.", "Choose print-sheet copies, columns, gutters and background color.", "Export a separate JPEG, PNG or WebP image."]}
    steps={["Choose a clear portrait image.", "Select the requested proportion, nominal DPI and background color.", "Optionally configure the number of copies, columns and gutter on a sheet.", "Prepare, review and download the image; confirm physical print sizing in your print dialog."]}
    faqs={[
      { question: "Does this tool certify that a photo meets passport rules?", answer: "No. It crops and sizes the image but does not check facial position, lighting, shadows or country-specific requirements." },
      { question: "Can I use a different background color?", answer: "Yes. Use the background color control to select the canvas color behind the cropped photo." },
    ]}
    note="The selected DPI sets output pixel dimensions but does not embed print metadata. Passport and visa rules vary; check current official requirements and print-dialog sizing before submitting." />;
}
