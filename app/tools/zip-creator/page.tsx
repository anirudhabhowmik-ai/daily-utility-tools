
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import ZipCreator from "./ZipCreator";

export const metadata: Metadata = {
  title: "Free ZIP File Creator Online – Create ZIP Archives | ToolsAB",
  description:
    "Create ZIP files online by combining multiple files into one archive. Choose compression settings, organize files in a folder, and download your ZIP directly from your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/zip-creator",
  },
};

export default function ZipCreatorPage() {
  return (
    <ToolLandingPage
      toolContent={<ZipCreator />}
      title="Free Online ZIP File Creator"
      summary="Combine multiple files into one ZIP archive. Add documents, images, videos, and other files, choose compression settings, and download your archive directly from your browser."
      highlights={[
        "Combine multiple files into one ZIP archive",
        "Add an optional folder inside the archive",
        "Choose from four compression levels",
        "Automatically handle duplicate filenames",
        "Create ZIP archives locally in your browser",
      ]}
      steps={[
        "Select multiple files from your device.",
        "Review the selected files and remove any you do not need.",
        "Choose an archive name and optional folder name.",
        "Select your preferred compression level.",
        "Click Create ZIP Archive and download the finished ZIP file.",
      ]}
      faqs={[
        {
          question: "How do I create a ZIP file online?",
          answer:
            "Select the files you want to combine, choose an archive name, and click Create ZIP Archive. Download the resulting ZIP file when processing finishes.",
        },
        {
          question: "Can I add multiple files to one ZIP?",
          answer:
            "Yes. You can select multiple files at once or add more files before creating the archive.",
        },
        {
          question: "Can I create a folder inside the ZIP file?",
          answer:
            "Yes. Enter an optional folder name in the archive settings. Your selected files will be placed inside that folder.",
        },
        {
          question: "Does ZIP compression reduce every file's size?",
          answer:
            "No. Text files and some documents may compress well, while already-compressed formats such as JPEG images and MP4 videos may become only slightly smaller.",
        },
        {
          question: "Are my files uploaded to a server?",
          answer:
            "No. The archive is generated locally in your browser using JavaScript. Your selected files are not uploaded to a ToolsAB server.",
        },
        {
          question: "How many files can I add?",
          answer:
            "The current tool allows up to 500 files with a combined original size of 500 MB. Actual processing capacity also depends on your device's available memory.",
        },
      ]}
      note="ZIP creation happens in your browser. Large archives can use substantial memory, so use smaller batches if your device struggles with processing."
    />
  );
}
