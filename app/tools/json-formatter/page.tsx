import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import JsonFormatter from "./JsonFormatter";

export const metadata: Metadata = {
  title: "JSON Formatter & Minifier Online | ToolsAB",
  description: "Format, minify, sort JSON keys, inspect simple JSON paths, and diagnose syntax errors locally in your browser.",
  alternates: { canonical: "/tools/json-formatter" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<JsonFormatter />} title="JSON Formatter" category="Developer Tools" summary="Inspect JSON with readable indentation, compact output, optional key sorting, a simple path query, and browser error positions when available." highlights={["Choose 2, 4, or 8-space indentation, or minify output.", "Recursively sort object keys while preserving array order.", "Query $, .property, [index], and quoted bracket paths."]} steps={["Paste your JSON and select indentation or sort options.", "Format the document and review any syntax error location.", "Enter a simple JSON path and format again to inspect the selected value.", "Copy or download the JSON output."]} faqs={[{ question: "What path syntax is supported?", answer: "The inspector supports the root $, dot-property names, numeric array indices, and quoted properties in brackets. It is not a full JSONPath implementation." }, { question: "Does formatting change my data?", answer: "Formatting changes presentation only. Sorting keys is optional, and array order remains unchanged." }]} note="The formatter uses the browser JSON parser; comments and non-standard syntax are not accepted. JSON path support is a deliberately small subset, not the full JSONPath standard." />;
}
