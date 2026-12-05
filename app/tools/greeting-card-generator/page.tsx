
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import GreetingCardGenerator from "./GreetingCardGenerator";

export const metadata: Metadata = {
  title: "Free International Greeting Card Maker | ToolsAB",
  description:
    "Create greeting cards with 1,028 themes, custom gradients, photos and 2,000 opening and floating animation styles. Export free PNG, JPG, GIF or video cards in your browser.",
  alternates: {
    canonical: "/tools/greeting-card-generator",
  },
};

export default function GreetingCardGeneratorPage() {
  return (
    <ToolLandingPage
      title="International Greeting Card Maker"
      summary="Create personalized greeting cards for festivals, birthdays, holidays and special occasions around the world. Choose from 1,028 themes or build a custom gradient, then animate and download your card."
      toolContent={<GreetingCardGenerator />}
      highlights={[
        "Country-based festival and occasion categories",
        "Personalized messages, recipient names and sender names",
        "1,028 ready-made themes plus custom gradients, patterns and colors",
        "2,000 selectable card-opening styles",
        "2,000 selectable floating-effect styles",
        "Upload your own photos",
        "Download still cards as PNG or JPG and animations as GIF or video",
        "All features free in your browser, with no account required",
      ]}
      steps={[
        "Select a country to explore its festival and occasion categories.",
        "Choose a festival, birthday, anniversary or another special occasion.",
        "Edit the headline, greeting message, recipient name and sender name.",
        "Choose a theme or create a custom gradient and pattern; add a font, colors or photo.",
        "Choose how the card opens, add a floating effect and adjust its speed or intensity.",
        "Download a still PNG/JPG or an animated GIF/video.",
      ]}
      faqs={[
        {
          question: "Can I create greeting cards for different countries?",
          answer:
            "Yes. Select a country to see its available festival and occasion categories. You can also choose universal occasions such as birthdays, anniversaries, weddings and thank-you wishes.",
        },
        {
          question: "Can I edit the greeting message?",
          answer:
            "Yes. You can edit the headline, personal message, recipient name and sender name before downloading your card.",
        },
        {
          question: "Can I upload my own photo?",
          answer:
            "Yes. You can upload an image from your device and position it above the headline or below the message in the card preview.",
        },
        {
          question: "Are animated greeting cards supported?",
          answer:
            "Yes. Choose from 2,000 card-opening styles and 2,000 floating-effect styles, then export an animated GIF or video. PNG and JPG downloads are still images.",
        },
        {
          question: "Can I use this greeting card maker without creating an account?",
          answer:
            "Yes. The editor works directly in your browser. You do not need to register or create an account.",
        },
        {
          question: "Can I create festival cards in different languages?",
          answer:
            "You can type or paste your own greeting text in a language supported by your device and browser. The available built-in messages are examples and are not a complete translation catalogue.",
        },
        {
          question: "Are festival dates automatically updated?",
          answer:
            "The current version provides occasion categories, not a live festival calendar. Some festival dates change each year, so check the date for the relevant year before preparing a time-sensitive greeting.",
        },
      ]}
      note="Your edits and uploaded photos are processed in your browser. All themes, custom design controls and animation exports are available without an account or feature lock. The country and festival catalogue is a starter collection that can be expanded."
    />
  );
}
