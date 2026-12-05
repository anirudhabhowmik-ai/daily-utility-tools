import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import YouTubeTagsGenerator from "./YouTubeTagsGenerator";

export const metadata: Metadata = {
  title: "YouTube Tags Generator – Draft Relevant Video Tags | ToolsAB",
  description: "Generate editable YouTube tag ideas from a video topic, title, and related keywords. Review a 500-character working limit and export a tag list.",
  alternates: { canonical: "/tools/youtube-tags-generator" },
};

export default function YouTubeTagsGeneratorPage() {
  return <ToolLandingPage title="YouTube Tags Generator" category="Creator tools" toolContent={<YouTubeTagsGenerator />}
    summary="Create a practical starting list of video-tag ideas from your topic, title, and related phrases. Suggestions are generated with simple text rules—not search data—so review every tag for accuracy and relevance."
    highlights={["Combine a required topic with optional title and keywords", "Generate, remove, and add individual tag ideas", "Deduplicate suggestions without regard to letter case", "Track a 500-character working limit", "Copy a comma-separated list or download a text file"]}
    steps={["Enter the main topic and optionally add your video title and related phrases.", "Choose Generate draft tags.", "Remove irrelevant suggestions and add any accurate tags you want to keep.", "Review the character count, then copy or download the list."]}
    faqs={[
      { question: "Does this tool use YouTube or search-volume data?", answer: "No. It generates text variations in your browser from the phrases you provide. It does not connect to YouTube, inspect current search results, or measure search volume." },
      { question: "Will these tags improve rankings or views?", answer: "No ranking or view outcome is promised. Tags are only one possible piece of video metadata, and this tool cannot predict platform recommendations or performance." },
      { question: "Why should I edit the generated suggestions?", answer: "The generator combines phrases with general modifiers, so some suggestions may not describe your particular video. Remove anything misleading or unrelated and add only accurate terms." },
      { question: "Are my topic and keywords uploaded?", answer: "No. Tag suggestions are generated locally in the browser; this tool does not send your phrases to a tag API." },
    ]}
    note="The character meter is a practical 500-character working limit for the generated list, not a guarantee of how every platform interface will treat pasted tags. Accurate metadata matters more than adding unrelated phrases; tags do not guarantee search rankings." />;
}
