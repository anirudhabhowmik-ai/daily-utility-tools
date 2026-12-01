import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CustomLotteryBuilder from "./CustomLotteryBuilder";

export const metadata: Metadata = {
  title: "Custom Lottery Builder – Free Random Winner Picker | ToolsAB",
  description:
    "Create your own custom lottery, spin a random name wheel, pick lucky draw winners, and select random numbers. Free online lottery and raffle picker with no registration.",
  alternates: {
    canonical: "/tools/custom-lottery-builder",
  },
  openGraph: {
    title: "Custom Lottery Builder – Random Winner Picker | ToolsAB",
    description:
      "Add your own names, numbers or items and select random winners using a spinning wheel or lucky draw.",
    url: "/tools/custom-lottery-builder",
    siteName: "ToolsAB",
    type: "website",
  },
};

export default function CustomLotteryBuilderPage() {
  return (
    <ToolLandingPage
      toolContent={<CustomLotteryBuilder />}
      title="Custom Lottery Builder – Free Random Winner Picker"
      summary="Create your own random draw in seconds with the free Custom Lottery Builder from ToolsAB. Add participant names, numbers, prizes, or any custom entries. Choose a spinning wheel or quick lucky draw, select one or multiple winners, and keep track of your results. Everything runs directly in your browser without registration."
      highlights={[
        "Create a custom lottery using your own names, numbers, prizes, or entries.",
        "Use an interactive spinning wheel to select a random entry.",
        "Choose the quick Lucky Draw mode for a simple winner reveal.",
        "Select multiple winners in a single draw.",
        "Optionally remove previous winners to prevent repeat selections.",
        "Add entries individually or paste a complete list.",
        "Shuffle, remove, and manage your entries easily.",
        "View previous winners during your current session.",
        "Copy your winner results to share or save.",
        "No account, registration, or additional software required.",
        "Entries are handled locally in your browser and are not sent to a ToolsAB server.",
      ]}
      steps={[
        "Enter a participant name, number, prize, or any item in the entry field.",
        "Click Add to include it in your lottery list. You can also paste multiple entries at once.",
        "Choose Spinning Wheel or Lucky Draw depending on the experience you prefer.",
        "Select how many winners you want to pick.",
        "Enable or disable the option to remove winners after each draw.",
        "Click Spin the Wheel or Pick Winner to start the selection.",
        "View your selected winner or winners and copy the results if needed.",
      ]}
      faqs={[
        {
          question: "Is the Custom Lottery Builder free?",
          answer:
            "Yes. The tool is free to use in your browser. You do not need to create an account or register.",
        },
        {
          question: "Can I add my own names and numbers?",
          answer:
            "Yes. You can add names, numbers, prize names, product names, or other custom text entries.",
        },
        {
          question: "Can I add multiple entries at once?",
          answer:
            "Yes. Use the paste multiple entries section to add a list. Put each entry on a separate line.",
        },
        {
          question: "Can I select more than one winner?",
          answer:
            "Yes. You can choose multiple winners in a single draw, provided you have enough entries.",
        },
        {
          question: "Can the same person win more than once?",
          answer:
            "You can control this with the Remove winners after each draw setting. When enabled, selected entries are removed from the remaining list. When disabled, entries remain available for future draws.",
        },
        {
          question: "Does the spinning wheel select a random winner?",
          answer:
            "Yes. The tool selects an entry randomly and animates the wheel to reveal the selected result. The wheel is intended for casual entertainment and informal selections.",
        },
        {
          question: "Are my entries uploaded to a server?",
          answer:
            "No. This version manages entries in your browser. Your participant list is not sent to a ToolsAB server.",
        },
        {
          question: "Can I use this for a classroom or office activity?",
          answer:
            "Yes. You can use it for informal classroom activities, team games, giveaways, prize selections, and other casual random draws.",
        },
        {
          question: "Is this an official lottery system?",
          answer:
            "No. This is a casual random selection tool. It is not a licensed lottery platform, gambling service, or certified drawing system.",
        },
      ]}
      note="For casual and entertainment purposes only. This tool is not an official lottery or gambling platform. Do not use it for regulated prize drawings or situations that require independently verified randomness."
    />
  );
}