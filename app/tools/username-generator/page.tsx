
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import UsernameGenerator from "./UsernameGenerator";

export const metadata: Metadata = {
  title: "Free Username Generator – Random, Gaming & Aesthetic Names | ToolsAB",
  description:
    "Generate creative usernames for gaming, Instagram, social media and personal profiles. Customize username styles, length and numbers. Free online username generator.",
  alternates: {
    canonical: "/tools/username-generator",
  },
};

export default function UsernameGeneratorPage() {
  return (
    <ToolLandingPage
      title="Username Generator"
      summary="Create creative username ideas for gaming, social media, online profiles and more. Choose a style, add your own keyword, customize the length and generate multiple username suggestions instantly."
      toolContent={<UsernameGenerator />}
      highlights={[
        "Generate 20, 50 or 100 username ideas",
        "Gaming, aesthetic, cute, funny and professional styles",
        "Customize username length and separators",
        "Use your own name or keyword",
        "Copy individual usernames or the complete list",
        "Save favorite username ideas in your browser",
        "Download username suggestions as a text file",
        "No account, backend or API required",
      ]}
      steps={[
        "Enter your name, nickname or a keyword (optional).",
        "Choose a username style such as Gaming, Aesthetic or Professional.",
        "Set the number of usernames and customize the length.",
        "Choose whether to include numbers and select a separator.",
        "Click Generate Usernames and copy or save your favorite ideas.",
      ]}
      faqs={[
        {
          question: "What is a username generator?",
          answer:
            "A username generator is a tool that creates username suggestions using words, keywords, numbers and different naming styles. It can help you find ideas for social media accounts, gaming profiles and other online identities.",
        },
        {
          question: "Can I generate gaming usernames?",
          answer:
            "Yes. Select the Gaming style to generate gamer tags and gaming-inspired username ideas.",
        },
        {
          question: "Can I use my own name in a username?",
          answer:
            "Yes. Enter your name, nickname or another keyword in the input field. The generator will use it as part of the suggested usernames.",
        },
        {
          question: "Can I generate aesthetic usernames?",
          answer:
            "Yes. Choose the Aesthetic style for soft, creative and visually appealing username ideas.",
        },
        {
          question: "Can I generate usernames without numbers?",
          answer:
            "Yes. Turn off the Include numbers option to generate username suggestions without random digits.",
        },
        {
          question: "Are generated usernames guaranteed to be available?",
          answer:
            "No. The tool generates username ideas but does not check availability on external websites. Check your preferred username directly on the platform where you want to use it.",
        },
        {
          question: "Does this username generator save my information?",
          answer:
            "Username generation happens in your browser. Favorite usernames are stored locally in your browser using local storage. They are not synchronized between devices.",
        },
        {
          question: "Is the username generator free?",
          answer:
            "Yes. You can generate, copy, save and download username suggestions for free without creating an account.",
        },
      ]}
      note="Generated usernames are suggestions only. Availability, length limits and allowed characters vary by platform. Always check the platform's username rules before using a suggestion."
    />
  );
}
