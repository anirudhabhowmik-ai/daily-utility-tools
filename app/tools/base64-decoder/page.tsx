import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import Base64Decoder from "./Base64Decoder";

export const metadata: Metadata = {
  title: "Base64 Decoder Online | ToolsAB",
  description: "Decode standard or URL-safe Base64 into UTF-8 text or download original binary bytes. Validation and decoding stay in your browser.",
  alternates: { canonical: "/tools/base64-decoder" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<Base64Decoder />} title="Base64 Decoder" category="Developer Tools" summary="Turn Base64 text back into readable UTF-8 content or save decoded non-text bytes as a binary file. The decoder accepts standard or URL-safe input, handles whitespace, and rejects malformed padding." highlights={["Decode standard or URL-safe Base64.", "Show valid UTF-8 as text and preserve non-UTF-8 data in a .bin download.", "Validate encoding and report decoded byte counts locally."]} steps={["Paste a Base64 value into the source box.", "Enable URL-safe mode when the value uses - and _ characters.", "Decode and review text output or the binary byte-count notice.", "Copy readable text or download the exact decoded bytes."]} faqs={[{ question: "Can it decode URL-safe Base64?", answer: "Yes. Turn on the URL-safe option to accept its alternate alphabet before decoding." }, { question: "What if the value is binary data?", answer: "Non-UTF-8 bytes are not rendered as corrupted text. Download the .bin result to preserve the original bytes." }]} note="Base64 is not encryption. Processing occurs locally. The decoder handles Base64 bytes and UTF-8 text; it does not identify or preview arbitrary file types." />;
}
