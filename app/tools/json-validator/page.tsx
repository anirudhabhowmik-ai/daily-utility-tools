import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import JsonValidator from "./JsonValidator";

export const metadata: Metadata = {
  title: "JSON Validator with Schema Checks | ToolsAB",
  description: "Validate JSON syntax and a documented subset of JSON Schema constraints, with path-based diagnostics and warnings for unsupported keywords.",
  alternates: { canonical: "/tools/json-validator" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<JsonValidator />} title="JSON Validator" category="Developer Tools" summary="Check JSON syntax and optionally test common constraints in a local, hand-written JSON Schema subset. Unsupported keywords are identified as warnings rather than silently treated as validation." highlights={["Report JSON syntax errors with line and column when the browser provides an offset.", "Check types, required keys, enum, lengths, patterns, numeric bounds, array limits, and nested properties.", "Show JSON paths for violations and warnings for unevaluated schema keywords."]} steps={["Paste the JSON value to validate.", "Optionally add a schema object using the supported subset.", "Validate and review syntax errors, path-based issues, and subset warnings.", "Copy or download the validation summary."]} faqs={[{ question: "Can I validate JSON without a schema?", answer: "Yes. Leave the optional schema editor empty to check JSON syntax only." }, { question: "Does this implement every JSON Schema keyword?", answer: "No. The checker supports a focused subset and warns about unknown keywords; it is not a complete JSON Schema validator." }]} note="The subset evaluator runs locally and is not a replacement for standards-compliant validation in production. Unsupported schema behaviors are not enforced." />;
}
