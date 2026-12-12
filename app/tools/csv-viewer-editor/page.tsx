
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CSVViewerEditor from "./CSVViewerEditor";

export const metadata: Metadata = {
  title: "Free CSV Viewer & Editor Online – Edit CSV Files | ToolsAB",
  description:
    "Open, view, search, and edit CSV files online. Update cells, rename columns, add or delete rows, and download your edited CSV. Free browser-based tool.",
  alternates: {
    canonical: "https://toolsab.com/tools/csv-viewer-editor",
  },
};

export default function CSVViewerEditorPage() {
  return (
    <ToolLandingPage
      toolContent={<CSVViewerEditor />}
      title="Free CSV Viewer & Editor"
      summary="Open CSV files in a spreadsheet-style editor. Search your data, edit individual cells, rename columns, add or delete rows, and download your updated CSV file directly from your browser."
      highlights={[
        "View CSV data in a spreadsheet-style table",
        "Edit individual cells and column names",
        "Search across CSV rows",
        "Add new rows and columns",
        "Delete unwanted rows and columns",
        "Download edited data as a CSV file",
        "Process files locally in your browser",
      ]}
      steps={[
        "Upload a CSV file from your computer.",
        "View your data in the editable table.",
        "Click any cell to change its contents.",
        "Rename columns or add and delete rows and columns.",
        "Use the search box to find specific data.",
        "Download your edited CSV file.",
      ]}
      faqs={[
        {
          question: "Can I edit individual cells in a CSV file?",
          answer:
            "Yes. Click a cell in the table and edit its value directly. Your changes are included when you download the updated CSV file.",
        },
        {
          question: "Can I add or delete rows?",
          answer:
            "Yes. Use the Add Row button to create a new row, or use the Delete button beside a row to remove it.",
        },
        {
          question: "Can I rename CSV column headers?",
          answer:
            "Yes. Edit the column name directly in the table header. The updated name is included in the downloaded CSV.",
        },
        {
          question: "Can I search for data in my CSV file?",
          answer:
            "Yes. Enter a word, number, or phrase in the search box to filter rows containing that text.",
        },
        {
          question: "Does this tool upload my CSV data?",
          answer:
            "No. The CSV file is parsed and edited locally in your browser. The tool does not send your data to a server.",
        },
        {
          question: "What is the maximum supported file size?",
          answer:
            "The tool accepts CSV files up to 25 MB and supports up to 100,000 data rows and 100 columns. Actual performance depends on your device and browser memory.",
        },
      ]}
      note="This editor supports CSV files with a header row. It preserves cell contents as text and exports the edited data as a new CSV file. Your original file is not modified."
    />
  );
}
