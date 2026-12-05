import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import XmlFormatter from "./XmlFormatter";

export const metadata: Metadata = {
  title: "XML Formatter & Validator Online | ToolsAB",
  description: "Format or compact XML locally with configurable indentation, parser error feedback, and preservation of mixed text content.",
  alternates: { canonical: "/tools/xml-formatter" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<XmlFormatter />} title="XML Formatter" category="Developer Tools" summary="Format XML with configurable indentation or compact valid markup. Preserve comments, declarations, and mixed text content while reviewing parser errors." highlights={["Choose indentation width for nested elements.", "Keep mixed text and markup inline to avoid changing text spacing.", "Compact valid XML with the browser XML serializer and download locally."]} steps={["Paste your XML source into the editor.", "Choose indentation or compact mode.", "Format the document and inspect parser feedback.", "Copy or download the result and verify serialization-sensitive content."]} faqs={[{ question: "Does the formatter validate XML schemas?", answer: "No. It parses XML well-formedness and reports parser errors, but it does not validate XSD or other schemas." }, { question: "Why are mixed-content elements kept inline?", answer: "Adding formatting whitespace between text and child elements can change the document's text value, so mixed content is serialized inline." }]} note="The browser parser and serializer may normalize XML. This is not an XML Schema validator; review namespaces, declarations, and application-sensitive whitespace." />;
}
