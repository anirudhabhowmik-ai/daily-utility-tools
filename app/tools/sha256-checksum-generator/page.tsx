
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import SHA256ChecksumGenerator from "./SHA256ChecksumGenerator";

export const metadata: Metadata = {
  title: "Free SHA256 Checksum Generator – Hash Text & Files | ToolsAB",
  description:
    "Generate SHA-256 checksums online from text or files. Calculate 64-character SHA256 hashes, copy results, and download checksum files directly in your browser.",
  alternates: {
    canonical: "https://toolsab.com/tools/sha256-checksum-generator",
  },
};

export default function SHA256ChecksumGeneratorPage() {
  return (
    <ToolLandingPage
      toolContent={<SHA256ChecksumGenerator />}
      title="Free SHA-256 Checksum Generator"
      summary="Generate SHA-256 hashes from text or files with this free online checksum generator. Check file integrity, create hash values, and copy or download results without installing software."
      highlights={[
        "Generate SHA-256 hashes from text and uploaded files.",
        "Get a 64-character hexadecimal checksum.",
        "Copy generated hashes or download them as text files.",
        "Process data locally in your browser without uploading it to a hashing server.",
        "Use the tool on desktop, tablet and mobile browsers.",
      ]}
      steps={[
        "Choose Text to SHA-256 or File to SHA-256.",
        "Enter your text or select a file from your device.",
        "Generate the SHA-256 checksum.",
        "Copy the generated hash or download the checksum file.",
        "Compare the hash with a trusted checksum to check whether data matches.",
      ]}
      faqs={[
        {
          question: "What is a SHA-256 checksum?",
          answer:
            "A SHA-256 checksum is a 256-bit hash value commonly displayed as 64 hexadecimal characters. It is generated from data using the SHA-256 cryptographic hash algorithm.",
        },
        {
          question: "How do I generate a SHA-256 hash for a file?",
          answer:
            "Select File to SHA-256, choose a file from your device, and let the browser calculate its hash. You can then copy or download the result.",
        },
        {
          question: "Can I generate a SHA-256 hash from text?",
          answer:
            "Yes. Select Text to SHA-256, enter your text and generate its checksum. Even a small change in the text produces a different hash in normal circumstances.",
        },
        {
          question: "Is SHA-256 encryption?",
          answer:
            "No. SHA-256 is a one-way cryptographic hash function, not encryption. A hash is not designed to be decrypted back into the original data.",
        },
        {
          question: "Are my files uploaded to a server?",
          answer:
            "No. This tool uses the browser's Web Crypto API to calculate the hash locally. The selected file is not sent to ToolsAB for hashing.",
        },
        {
          question: "Can two different files have the same SHA-256 hash?",
          answer:
            "A hash collision is theoretically possible, but finding two different inputs with the same SHA-256 hash is considered computationally infeasible with current practical methods.",
        },
      ]}
      note="The browser's Web Crypto API generally requires a secure context, such as HTTPS or localhost. Large files may require substantial device memory because this version reads the complete file before hashing."
    />
  );
}
