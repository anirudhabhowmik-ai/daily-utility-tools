import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import XmlToJsonConverter from "./XmlToJsonConverter";

export const metadata: Metadata = {
  title: "XML to JSON Converter Online | Free XML Translator | ToolsAB",
  description: "Convert well-formed XML to formatted JSON in your browser. Preserve attributes, group repeated elements into arrays, and download the result.",
  alternates: { canonical: "/tools/xml-to-json-converter" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<XmlToJsonConverter />} title="XML to JSON Converter" category="Developer Tools" summary="Convert XML documents into formatted JSON without uploading source text. The converter retains the root element, can preserve attributes, and groups repeated sibling tags into arrays." highlights={["Convert well-formed XML locally in your browser.", "Choose whether to include attributes as @-prefixed JSON properties.", "Keep repeated XML elements together as arrays.", "Copy formatted JSON or download a .json file."]} steps={["Paste an XML document into the input area.", "Choose whether XML attributes should be included.", "Convert and check the formatted JSON result.", "Copy the JSON or download it for another application."]} faqs={[{ question: "How are repeated XML tags represented?", answer: "Sibling elements with the same tag name are grouped into a JSON array, including when there is only one matching element." }, { question: "Are XML attributes retained?", answer: "Yes, by default. Attributes appear as properties prefixed with @, such as @id. You can turn that option off." }]} note="The converter expects well-formed XML and rejects DOCTYPE declarations. Mixed content is represented with a #text property alongside child elements; XML namespaces are preserved in tag names." />;
}
