import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import UrlEncoderDecoder from "./UrlEncoderDecoder";

export const metadata: Metadata = {
  title: "URL Encoder & Decoder Online | ToolsAB",
  description: "Encode or decode URI components, complete URIs, and form data with separate modes and explicit malformed escape errors.",
  alternates: { canonical: "/tools/url-encoder-decoder" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<UrlEncoderDecoder />} title="URL Encoder/Decoder" category="Developer Tools" summary="Prepare text for URLs or decode percent-encoded values. Select URI-component, full-URI, or form-data behavior and switch between encoding and decoding." highlights={["Encode or decode individual components and complete URI strings.", "Convert key=value lines to form encoding or expand query strings while retaining repeated keys.", "Report malformed percent escapes and invalid form-data lines."]} steps={["Paste text, a URI, or form values into the input.", "Select Encode or Decode and choose the matching mode.", "Process the input and review the output.", "Copy or download the result for your application."]} faqs={[{ question: "When should I choose URI component mode?", answer: "Use it for an individual value or piece of text. Full URI mode preserves URI delimiter characters while encoding a complete address." }, { question: "How does form data differ?", answer: "Form mode uses URLSearchParams, where plus signs decode to spaces. Component mode leaves literal plus signs unchanged." }]} note="Encoding modes follow browser URI functions and URLSearchParams, which have different reserved-character and plus-sign behavior. Use the same mode for round trips." />;
}
