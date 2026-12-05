import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import UuidGenerator from "./UuidGenerator";

export const metadata: Metadata = {
  title: "UUID Generator – UUID v4 & v7 Online | ToolsAB",
  description: "Generate batches of cryptographically random UUID v4 or timestamp-based UUID v7 values in your browser, with case and batch-size controls.",
  alternates: { canonical: "/tools/uuid-generator" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<UuidGenerator />} title="UUID Generator" category="Developer Tools" summary="Create batches of UUID v4 or v7 identifiers for development and testing. Select the version, batch size, and letter case, then copy or download newline-separated output." highlights={["Generate 1–1,000 identifiers at a time.", "Choose UUID v4 random values or timestamp-based UUID v7 values.", "Use browser cryptographic randomness and uppercase or lowercase formatting."]} steps={["Choose the UUID version accepted by your application.", "Set a batch size and preferred case.", "Generate and review the output.", "Copy or download the UUID batch."]} faqs={[{ question: "How do UUID v4 and v7 differ?", answer: "UUID v4 uses random bits. UUID v7 includes a millisecond timestamp; multiple values from the same millisecond are not guaranteed to be strictly ordered relative to one another." }, { question: "Are generated values created on a server?", answer: "No. Values are generated in this browser using its cryptographic random-number generator. Generation requires a secure browser context." }]} note="UUID v7 reveals approximate creation time and is not guaranteed strictly monotonic within a millisecond. Use the version supported by your application." />;
}
