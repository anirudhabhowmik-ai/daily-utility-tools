
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import HexViewer from "./HexViewer";

export const metadata: Metadata = {
  title: "Free Hex Viewer Online – View File Hexadecimal Data | ToolsAB",
  description:
    "Open and inspect files online with a free hex viewer. View hexadecimal bytes, ASCII text, file offsets, search binary data and export hex dumps directly in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/hex-viewer",
  },
};

export default function HexViewerPage() {
  return (
    <ToolLandingPage
      toolContent={<HexViewer />}
      title="Free Online Hex Viewer"
      summary="Inspect the raw contents of any file using hexadecimal and ASCII representations. View byte offsets, search for specific byte sequences, explore binary data and export a readable hex dump directly from your browser."
      highlights={[
        "Open files of different formats for hexadecimal inspection.",
        "View hexadecimal bytes alongside readable ASCII characters.",
        "See byte offsets in hexadecimal format.",
        "Search files using hexadecimal sequences or ASCII text.",
        "Navigate through matching search results.",
        "Choose 8, 16 or 32 bytes per row.",
        "Copy hexadecimal or ASCII data to your clipboard.",
        "Export the file's hexadecimal representation as a text dump.",
        "Process files locally without uploading them to a server.",
      ]}
      steps={[
        "Select a file from your device or drag it into the upload area.",
        "Inspect its hexadecimal bytes, ASCII representation and offsets.",
        "Choose how many bytes you want displayed per row.",
        "Search for a hexadecimal sequence or readable ASCII text.",
        "Navigate through matches and export the hex dump if needed.",
      ]}
      faqs={[
        {
          question: "What is a hex viewer?",
          answer:
            "A hex viewer displays the raw bytes of a file in hexadecimal notation. It often displays a corresponding ASCII representation so users can inspect readable text alongside binary data.",
        },
        {
          question: "Can I open any file type?",
          answer:
            "Yes. The tool reads raw file bytes, so it can inspect many file formats, including images, documents, archives, executables and plain text files. It does not decode or execute those formats.",
        },
        {
          question: "What does the offset column mean?",
          answer:
            "The offset identifies the position of a byte from the beginning of the file. It is displayed in hexadecimal notation.",
        },
        {
          question: "What does FF or 4D mean in hexadecimal?",
          answer:
            "Each pair of hexadecimal characters represents one byte. For example, FF represents decimal 255 and 4D represents decimal 77.",
        },
        {
          question: "Why are some ASCII characters displayed as dots?",
          answer:
            "The ASCII column shows printable basic ASCII characters. Bytes outside the printable ASCII range are displayed as dots to make binary data easier to inspect.",
        },
        {
          question: "Can I search for hexadecimal bytes?",
          answer:
            "Yes. Choose Hexadecimal search and enter byte pairs such as 4D 5A or FF D8 FF. You can also search for readable ASCII text.",
        },
        {
          question: "Are my files uploaded to a server?",
          answer:
            "No. The file is read locally using your browser's File API. The tool does not send your file to a ToolsAB server.",
        },
        {
          question: "What is the maximum supported file size?",
          answer:
            "The current file size limit is 50 MB. Large files may use considerable browser memory.",
        },
      ]}
      note="This tool displays raw bytes and does not modify the original file. The ASCII view covers printable basic ASCII characters; it is not a complete Unicode text decoder. Files are limited to 50 MB, and large hex dumps can require significant browser memory."
    />
  );
}
