import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CssMinifier from "./CssMinifier";

export const metadata: Metadata = {
  title: "CSS Minifier Online | ToolsAB",
  description: "Minify CSS locally with optional comment preservation, quoted-string handling, and spacing retained around common math operators.",
  alternates: { canonical: "/tools/css-minifier" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<CssMinifier />} title="CSS Minifier" category="Developer Tools" summary="Reduce CSS whitespace for a more compact stylesheet. The browser-based lexical minifier preserves strings, retains important comments, can keep ordinary comments, and reports unclosed comments or strings." highlights={["Remove ordinary comments and unnecessary spacing, with an option to retain comments.", "Preserve quoted strings and required spacing around common CSS math operators.", "Review the approximate character savings and download the .css output."]} steps={["Paste your CSS source into the editor.", "Choose whether to retain ordinary comments.", "Minify and inspect the result and character-count estimate.", "Copy or download the resulting CSS, then test it in your project."]} faqs={[{ question: "Does minifying CSS change its behavior?", answer: "This lightweight scanner is not a full CSS parser or optimizer. Review and test output in your project before shipping." }, { question: "Are important comments retained?", answer: "Yes. Comments beginning with /*! are always preserved; the checkbox also keeps ordinary comments." }]} note="This tool does not rewrite selectors or declarations and cannot validate the full CSS grammar. Savings are based on character counts, not compressed transfer size." />;
}
