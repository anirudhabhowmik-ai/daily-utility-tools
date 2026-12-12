
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CSVMerger from "./CSVMerger";

export const metadata: Metadata = {
  title: "Free CSV Merger Online – Combine Multiple CSV Files | ToolsAB",
  description:
    "Merge multiple CSV files into one online. Combine columns, preview the merged data, and download your CSV file. Free browser-based CSV merger.",
  alternates: {
    canonical: "https://toolsab.com/tools/csv-merger",
  },
};

export default function CSVMergerPage() {
  return (
    <ToolLandingPage
      toolContent={<CSVMerger />}
      title="Free CSV Merger"
      summary="Combine multiple CSV files into one organized CSV file directly in your browser. Choose how columns are handled, preview the merged data, and download the result."
      highlights={[
        "Merge multiple CSV files into one",
        "Combine columns from files with different headers",
        "Preview merged rows before downloading",
        "Reorder or remove files before merging",
        "Browser-based processing with no account required",
      ]}
      steps={[
        "Upload two or more CSV files from your device.",
        "Arrange the files in the order you want.",
        "Choose whether to combine all columns or use the first file's columns.",
        "Click Merge CSV Files to combine your data.",
        "Preview the result and download the merged CSV.",
      ]}
      faqs={[
        {
          question: "Can I merge CSV files with different columns?",
          answer:
            "Yes. Select Combine All Columns. The merger creates a combined set of columns and leaves blank values where a particular file does not contain a column.",
        },
        {
          question: "Does the CSV merger upload my files?",
          answer:
            "No. CSV files are read and processed in your browser. They are not sent to a server by this tool.",
        },
        {
          question: "How many CSV files can I merge?",
          answer:
            "You can select up to 30 CSV files, with a combined file size limit of 100 MB. Actual processing capacity also depends on your device's available memory.",
        },
        {
          question: "Will the original files be changed?",
          answer:
            "No. The tool creates a separate merged CSV file. Your original files remain unchanged.",
        },
        {
          question: "Can I change the order of the files?",
          answer:
            "Yes. Use the up and down controls next to each file. The merged rows follow the selected file order.",
        },
      ]}
      note="The tool expects CSV files with a header row. Very large files may require substantial browser memory. Always check the preview and downloaded file before using merged data in important workflows."
    />
  );
}
