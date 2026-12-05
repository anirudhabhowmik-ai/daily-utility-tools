import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import Base64Encoder from "./Base64Encoder";

export const metadata: Metadata = {
  title: "Base64 Encoder Online | ToolsAB",
  description: "Encode Unicode text or hexadecimal bytes as standard or URL-safe Base64 in your browser, without uploading your input.",
  alternates: { canonical: "/tools/base64-encoder" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<Base64Encoder />} title="Base64 Encoder" category="Developer Tools" summary="Encode UTF-8 text or raw hexadecimal byte pairs as standard Base64 or the URL-safe variant. Output is generated locally and ready to copy." highlights={["Encode Unicode text through its UTF-8 bytes or enter raw bytes as hexadecimal pairs.", "Switch between padded standard and unpadded URL-safe Base64 output.", "Report input byte counts without sending source data to a server."]} steps={["Choose UTF-8 text or hexadecimal byte input.", "Enter text or complete hex pairs, then select URL-safe mode if needed.", "Encode and inspect the resulting Base64 string.", "Copy or download the encoded result."]} faqs={[{ question: "Is Base64 encryption?", answer: "No. Base64 is a reversible text encoding and does not protect confidential information." }, { question: "How should hexadecimal input be entered?", answer: "Enter complete two-digit byte pairs, such as 48 65 6c 6c 6f. Separators such as spaces are optional." }]} note="This tool encodes text or hexadecimal bytes, not files. Base64 is not encryption; use a separate cryptographic method to protect sensitive information." />;
}
