import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RemoveDuplicateLines from "./RemoveDuplicateLines";

export const metadata: Metadata = {
  title: "Free Duplicate Line Remover – Clean Text Lists | ToolsAB",
  description: "Remove duplicate lines while preserving first occurrence order. Configure whitespace, case, Unicode normalization, and blank-line handling locally.",
  alternates: { canonical: "/tools/remove-duplicate-lines" },
};

export default function Page() {
  return (
    <ToolLandingPage
      title="Remove Duplicate Lines"
      category="Text & Writing"
      summary="Clean up repeated entries in a pasted list, log, or set of notes. Select exact, trimmed, or collapsed-whitespace comparisons, optionally ignore case or normalize Unicode, and keep the first original line in its existing position."
      toolContent={<RemoveDuplicateLines />}
      highlights={[
        "Keep the first occurrence of each unique line in its original position.",
        "Compare exact text, trim edges, or collapse repeated whitespace.",
        "Optionally ignore case, choose NFC or NFKC Unicode normalization, or keep one blank line.",
        "See how many lines remain and copy or download the cleaned list.",
      ]}
      steps={[
        "Paste or type one item per line.",
        "Choose whitespace matching, case sensitivity, Unicode normalization, and blank-line handling.",
        "Review the live unique-line result and removed-line count.",
        "Copy the cleaned text or download it as a plain-text file.",
      ]}
      faqs={[
        { question: "Does the tool reorder my list?", answer: "No. It keeps the first occurrence of every unique line in its original order." },
        { question: "Does normalization change my retained text?", answer: "No. Trimming, whitespace collapsing, case folding, and Unicode normalization are used only for comparison; the first retained line keeps its original spelling and spacing." },
        { question: "What happens to blank lines?", answer: "Blank lines are removed by default. Turn on Keep one blank line to retain a single blank entry." },
        { question: "Is there a file or line limit?", answer: "The workspace processes pasted text locally in your browser. Very large inputs may depend on available device memory." },
      ]}
      note="When trimming is enabled, leading and trailing spaces are used only for comparison; the first retained line keeps its original text."
    />
  );
}
