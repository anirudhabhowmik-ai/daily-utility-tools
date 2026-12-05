import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CsvToJsonConverter from "./CsvToJsonConverter";

export const metadata: Metadata = {
  title: "CSV to JSON Converter Online | Convert CSV Rows to JSON | ToolsAB",
  description: "Convert CSV data to formatted JSON online. Handle headers, quoted commas, escaped quotes, and optional number and boolean inference in your browser.",
  alternates: { canonical: "/tools/csv-to-json-converter" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<CsvToJsonConverter />} title="CSV to JSON Converter" category="Developer Tools" summary="Turn CSV rows into a JSON array of objects with configurable headers and optional value inference. Quoted commas, escaped quotes, and multiline quoted fields are handled locally in your browser." highlights={["Parse standard comma-separated fields, including quoted commas and newlines.", "Use the first row as headers or generate column names automatically.", "Optionally convert numeric, boolean, and empty values to JSON types.", "Copy or download formatted JSON without uploading your data."]} steps={["Paste CSV text, including its header row if available.", "Choose how to handle headers and value types.", "Convert and review the JSON array.", "Copy or download the result."]} faqs={[{ question: "Does the converter handle commas inside a field?", answer: "Yes. Enclose fields that contain commas in double quotes, following common CSV conventions." }, { question: "Will values become numbers automatically?", answer: "No, not by default. Turn on type inference to convert valid numbers, true/false values, and empty cells; otherwise values remain strings." }]} note="Input is limited to 5 MB and 50,000 data rows. Type inference can change the original representation of values such as leading-zero identifiers, so leave it off when exact text matters." />;
}
