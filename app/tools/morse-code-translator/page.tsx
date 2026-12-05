import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import MorseCodeTranslator from "./MorseCodeTranslator";

export const metadata: Metadata = {
  title: "Free Morse Code Translator – Text, Code & Audio Tones | ToolsAB",
  description: "Translate text and International Morse code with punctuation, accent normalization, and unknown-symbol reporting. Play tones up to 30 seconds locally.",
  alternates: { canonical: "/tools/morse-code-translator" },
};

export default function Page() {
  return (
    <ToolLandingPage
      title="Morse Code Translator"
      category="Text & Writing"
      summary="Encode a message as International Morse or decode dot-and-dash groups back to text. The translator supports letters, digits, punctuation, accented letters, explicit word spacing, error markers, and bounded audio playback."
      toolContent={<MorseCodeTranslator />}
      highlights={[
        "Switch between text-to-Morse and Morse-to-text translation.",
        "Use slashes or line breaks between Morse words; accented letters normalize to their base character.",
        "See unsupported characters and malformed code groups rather than losing them silently.",
        "Choose slow, standard, or fast tones with a 30-second playback limit.",
        "Copy or download translations processed locally.",
      ]}
      steps={[
        "Choose Text to Morse or Morse to text.",
        "Enter plain text, or separate Morse letters with one space and words with slashes or line breaks.",
        "Review the translation and any unsupported-item warnings.",
        "Copy or download the result, or choose a speed and play a short encoded message.",
      ]}
      faqs={[
        { question: "How do I separate words when decoding Morse?", answer: "Use a forward slash between words, such as .... . / .-.. .., or use a wider gap of two or more spaces. Separate individual Morse letters with one space." },
        { question: "Which characters are included?", answer: "The translator includes A–Z, 0–9, and common punctuation. Unsupported symbols are identified with a marker rather than silently dropped." },
        { question: "Why is audio playback unavailable?", answer: "Tone playback needs browser Web Audio support, supported input, and a message estimated at 30 seconds or less. Shorten long text or choose a faster tone speed." },
      ]}
      note="Morse spacing is significant when decoding. Use one space between letters and a slash between words for the clearest result."
    />
  );
}
