
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import WordCharacterCounter from "./WordCharacterCounter";

export const metadata: Metadata = {
  title: "Free Word Counter & Character Counter – Online Text Analyzer",
  description:
    "Count words, characters, sentences and paragraphs instantly. Analyze reading time, keyword frequency and social media character limits with this free online word counter.",
  alternates: {
    canonical: "/tools/word-character-counter",
  },
  keywords: [
    "word counter",
    "character counter",
    "free word counter",
    "online character counter",
    "sentence counter",
    "paragraph counter",
    "reading time calculator",
    "Instagram character counter",
    "YouTube character counter",
    "text analyzer",
  ],
};

export default function WordCharacterCounterPage() {
  return (
    <ToolLandingPage
      title="Word & Character Counter"
      summary="Count words, characters, sentences and paragraphs instantly. Analyze your writing, check social media character limits and improve your text with a collection of useful writing tools."
      toolContent={<WordCharacterCounter />}
      highlights={[
        "Count words, characters, sentences, paragraphs and lines in real time.",
        "Check character limits for popular social media platforms.",
        "Analyze frequently used keywords and reading time.",
        "Find and replace text, clean formatting and remove duplicate lines.",
        "Copy your text or download it as a TXT file.",
        "Your text stays in your browser and can be saved locally.",
      ]}
      steps={[
        "Type directly into the editor or paste your existing text.",
        "View live word, character, sentence and paragraph statistics.",
        "Select a social media platform to check its character limit.",
        "Use the writing tools to clean, edit and analyze your text.",
        "Copy your finished text or download it as a text file.",
      ]}
      faqs={[
        {
          question: "How does the word counter work?",
          answer:
            "The tool counts words by identifying groups of non-whitespace characters. Statistics update automatically as you type or edit your text.",
        },
        {
          question: "What is the difference between characters with and without spaces?",
          answer:
            "Characters with spaces include spaces, tabs and line breaks. Characters without spaces exclude whitespace characters.",
        },
        {
          question: "Does this tool count sentences and paragraphs?",
          answer:
            "Yes. It estimates sentence counts using common sentence-ending punctuation and counts paragraphs separated by blank lines.",
        },
        {
          question: "Can I check social media character limits?",
          answer:
            "Yes. Choose a supported platform or text field to see your current character usage against its configured limit.",
        },
        {
          question: "Is my text uploaded to a server?",
          answer:
            "No. Text analysis and editing happen in your browser. The optional saved draft is stored in your browser's local storage.",
        },
        {
          question: "Can I download my text?",
          answer:
            "Yes. You can copy the text to your clipboard or download it as a plain TXT file.",
        },
      ]}
      note="This tool processes text locally in your browser. Character and sentence counts are estimates based on common text-counting conventions; platform limits and counting rules may differ."
    />
  );
}
