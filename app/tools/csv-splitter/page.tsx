
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CSVSplitter from "./CSVSplitter";

export const metadata: Metadata = {
  title: "Free CSV Splitter Online – Split Large CSV Files | ToolsAB",
  description:
    "Split large CSV files into smaller files by row count or number of files. Keep headers in every part and download the results as a ZIP. Free browser-based CSV splitter.",
  alternates: {
    canonical: "https://toolsab.com/tools/csv-splitter",
  },
};

export default function CSVSplitterPage() {
  return (
    <ToolLandingPage
      toolContent={<CSVSplitter />}
      title="Free CSV Splitter"
      summary="Split a large CSV file into smaller, manageable files directly in your browser. Choose how many rows each file should contain or divide your data into a fixed number of files."
      highlights={[
        "Split CSV files by row count",
        "Divide data into a chosen number of files",
        "Automatically preserve headers in every output file",
        "Preview the contents of each split file",
        "Download individual CSV files or all parts as a ZIP",
        "No account, backend, or API required",
      ]}
      steps={[
        "Upload a CSV file from your device.",
        "Choose whether to split by rows or by the number of output files.",
        "Enter your preferred split settings.",
        "Click Split CSV File to process your data.",
        "Preview the generated files and download them individually or together as a ZIP.",
      ]}
      faqs={[
        {
          question: "How does the CSV splitter work?",
          answer:
            "It reads your CSV file in your browser and divides its data rows into smaller groups based on your selected settings. Each output file includes the original header row.",
        },
        {
          question: "Can I split a CSV file by a specific number of rows?",
          answer:
            "Yes. Choose Split by Rows and enter the number of data rows you want in each output file.",
        },
        {
          question: "Can I split one CSV into a fixed number of files?",
          answer:
            "Yes. Choose Split into a Fixed Number of Files and enter the number of output files. The data rows are distributed as evenly as possible.",
        },
        {
          question: "Will every output file contain the column headers?",
          answer:
            "Yes. The original header row is automatically copied into every generated CSV file.",
        },
        {
          question: "Can I download all split files together?",
          answer:
            "Yes. Use Download All as ZIP to download all generated CSV files in one ZIP archive. You can also download individual parts.",
        },
        {
          question: "Are my CSV files uploaded to a server?",
          answer:
            "No. This tool processes your selected file locally in your browser. It does not send your CSV data to a server.",
        },
      ]}
      note="The splitter expects a CSV file with a header row and consistent column counts. Files are processed in your browser, so large files can use significant memory. The tool supports a maximum input size of 100 MB and up to 100 output files."
    />
  );
}
