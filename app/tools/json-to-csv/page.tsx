import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import JsonToCsv from "./JsonToCsv";

export const metadata: Metadata = {
  title: "JSON to CSV Converter Online | ToolsAB",
  description: "Convert JSON records to CSV with flattened nested keys, selectable delimiters and headers, configurable quoting, and an optional formula guard.",
  alternates: { canonical: "/tools/json-to-csv" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<JsonToCsv />} title="JSON to CSV" category="Developer Tools" summary="Turn a JSON object or array into spreadsheet-ready CSV. Configure delimiter, headers, field quoting, and an optional guard for formula-like cells." highlights={["Flatten nested object properties into dot-path columns while escaping literal separators to avoid key collisions.", "Choose comma, semicolon, tab, or pipe delimiters and optional headers.", "Quote every field or quote only fields that require CSV escaping; optionally prefix formula-like cells."]} steps={["Paste valid JSON into the input editor.", "Select the delimiter, header, quoting, and formula-guard options.", "Convert and review the reported row and column counts.", "Copy or download the .csv file and verify spreadsheet import settings."]} faqs={[{ question: "Can I convert one JSON object?", answer: "Yes. A single object is treated as one CSV record; an array is treated as multiple rows." }, { question: "What does the formula guard do?", answer: "It prefixes cells beginning with =, +, - or @ with an apostrophe to reduce spreadsheet formula execution risk. Check behavior in your target application." }]} note="Nested arrays are serialized as JSON strings in cells. Literal periods, tildes, and empty key segments are escaped in nested paths to prevent ambiguous column names. The formula guard changes cell values and is not a guarantee against every spreadsheet-specific import behavior." />;
}
