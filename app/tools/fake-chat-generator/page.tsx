
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import FakeChat from "./FakeChat";

export const metadata: Metadata = {
  title: "Fake Chat Generator - Create Custom Conversations | ToolsAB",
  description:
    "Create fictional chat conversations with custom contacts, saved messages, and automatic replies. Build your own message and reply combinations for free.",
  alternates: {
    canonical: "/tools/fake-chat-generator",
  },
};

export default function FakeChatGeneratorPage() {
  return (
    <ToolLandingPage
      title="Fake Chat Generator"
      summary="Create realistic fictional chat conversations. Save your own messages and replies, then watch your simulated contact respond automatically."
      toolContent={<FakeChat />}
      highlights={[
        "Create fictional contacts",
        "Save unlimited custom message and reply pairs",
        "Use multiple replies for the same message",
        "Automatic replies in the simulated chat",
        "Your conversations are saved in your browser",
      ]}
      steps={[
        "Create a fictional contact.",
        "Save a message and its matching reply.",
        "Open the chat and send your saved message.",
        "The contact automatically responds with one of your saved replies.",
      ]}
      faqs={[
        {
          question: "Can I create my own messages and replies?",
          answer:
            "Yes. You can define any message and any reply you want, and save multiple combinations.",
        },
        {
          question: "Can I save multiple replies for the same message?",
          answer:
            "Yes. If you save multiple replies for the same message, the simulator randomly chooses one when that message is sent.",
        },
        {
          question: "Are chats saved?",
          answer:
            "Yes. Contacts, saved message pairs, and conversations are stored in your browser using local storage.",
        },
        {
          question: "Does this send real WhatsApp messages?",
          answer:
            "No. This is a fictional chat simulator. It does not connect to WhatsApp or send real messages.",
        },
      ]}
      note="This tool creates fictional conversations for entertainment and demonstration. It is not affiliated with WhatsApp."
    />
  );
}
