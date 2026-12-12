
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ZipExtractor from "./ZipExtractor";

export const metadata: Metadata = {
  title: "Free ZIP Extractor Online – Open and Extract ZIP Files | ToolsAB",
  description:
    "Open ZIP files online, view archive contents, preview supported files, and extract individual files or complete archives directly in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/zip-extractor",
  },
};

export default function ZipExtractorPage() {
  return (
    <ToolLandingPage
      toolContent={<ZipExtractor />}
      title="Free Online ZIP Extractor"
      summary="Open ZIP archives directly in your browser. Browse archive contents, preview supported files, select individual items, and extract files to your device."
      highlights={[
        "Open ZIP archives without installing software",
        "View files and folders inside an archive",
        "Search archive contents",
        "Preview supported images and text files",
        "Extract individual files or complete archives",
        "Preserve folder structure when saving to a destination folder",
        "Browser-based processing without uploading files to a ToolsAB server",
      ]}
      steps={[
        "Select a ZIP archive from your device.",
        "Browse the files and folders inside the archive.",
        "Preview supported files or select the files you want.",
        "Choose whether to extract all files or only selected files.",
        "Choose a destination folder when your browser supports it, or download the extracted files individually.",
      ]}
      faqs={[
        {
          question: "How do I extract a ZIP file online?",
          answer:
            "Select your ZIP archive, review its contents, and click Extract Files. You can extract the entire archive or only the files you select.",
        },
        {
          question: "Can I extract individual files from a ZIP?",
          answer:
            "Yes. You can select individual files and use their Download option, or choose the selected-files extraction option.",
        },
        {
          question: "Can I preview files inside a ZIP archive?",
          answer:
            "Yes. The tool can preview supported text files and common image formats. Other file types can still be extracted and downloaded.",
        },
        {
          question: "Does this ZIP extractor preserve folders?",
          answer:
            "Yes. When using a compatible browser's folder-saving feature, the original folder structure is preserved during extraction.",
        },
        {
          question: "Are my ZIP files uploaded to a server?",
          answer:
            "No. The archive is processed locally in your browser. Your files are not uploaded to a ToolsAB server.",
        },
        {
          question: "Can I extract password-protected ZIP files?",
          answer:
            "Password-protected ZIP archives are not supported by this version of the tool.",
        },
        {
          question: "Which archive formats are supported?",
          answer:
            "This tool is designed for standard ZIP archives. Formats such as RAR, 7Z, and TAR are not supported.",
        },
      ]}
      note="The current version supports ZIP archives up to 250 MB, with up to 1,000 archive entries and a 500 MB cumulative extraction limit. Large archives may require significant browser memory."
    />
  );
}
