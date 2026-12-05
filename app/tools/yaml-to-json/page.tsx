import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import YamlToJson from "./YamlToJson";

export const metadata: Metadata = {
  title: "YAML to JSON Converter Online | ToolsAB",
  description: "Convert a documented subset of YAML to formatted JSON locally, with line diagnostics and explicit errors for unsupported YAML syntax.",
  alternates: { canonical: "/tools/yaml-to-json" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<YamlToJson />} title="YAML to JSON" category="Developer Tools" summary="Convert common indentation-based YAML maps and lists into formatted JSON with configurable output indentation and line-aware parse errors." highlights={["Convert common mappings, sequences, scalar values, and nested flow collections.", "Reject duplicate keys and unsupported YAML constructs with clear diagnostics.", "Copy or download converted JSON without uploading source text."]} steps={["Paste YAML using spaces for indentation.", "Choose 2- or 4-space JSON output.", "Convert and review the result or line-specific parser message.", "Copy or download the generated JSON."]} faqs={[{ question: "Does this accept all YAML syntax?", answer: "No. This hand-written parser supports a focused subset of common maps, lists, scalars, and flow collections; it is not a full YAML implementation." }, { question: "Which YAML features are unsupported?", answer: "Tags, anchors, aliases, block scalars, tab indentation, and special floating-point values are rejected rather than evaluated or guessed." }]} note="Review converted data before use. YAML timestamps and other implicit typing may differ from full YAML implementations; use spaces and verify nested indentation." />;
}
