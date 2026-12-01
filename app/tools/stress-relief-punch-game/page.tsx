
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import StressReliefPunchGame from "./StressReliefPunchGame";

export const metadata: Metadata = {
  title: "Stress Relief Punch Game – Free Online Punching Game | ToolsAB",
  description:
    "Play a free online stress relief punching game. Upload a photo, create a funny cartoon character and enjoy a playful 3D punching game directly in your browser.",
  alternates: {
    canonical: "/tools/stress-relief-punch-game",
  },
  openGraph: {
    title: "Stress Relief Punch Game | ToolsAB",
    description:
      "Create a funny cartoon character and enjoy a free browser-based punching arcade game.",
    url: "/tools/stress-relief-punch-game",
    siteName: "ToolsAB",
    type: "website",
  },
};

export default function StressReliefPunchGamePage() {
  return (
    <ToolLandingPage
      toolContent={<StressReliefPunchGame />}
      title="Stress Relief Punch Game"
      summary="Take a playful break with this free online punching game. Add a photo, give your cartoon character a funny name and tap the punch button to enjoy an entertaining arcade experience. Your photo is processed locally in your browser."
      highlights={[
        "Upload an image from your device to personalize your cartoon character.",
        "Give your character a custom display name.",
        "Enjoy interactive 3D character movement and punch effects.",
        "Track your punches and game score as you play.",
        "No account, registration or AI API required.",
        "Your selected photo is not uploaded to a ToolsAB server.",
      ]}
      steps={[
        "Enter a name for your cartoon character.",
        "Optionally select a photo from your device.",
        "View your character in the game area.",
        "Press the Punch button to play and increase your score.",
        "Reset the game whenever you want to start a fresh round.",
      ]}
      faqs={[
        {
          question: "Is this punching game free?",
          answer:
            "Yes. You can play for free in your browser without creating an account.",
        },
        {
          question: "Can I upload my own photo?",
          answer:
            "Yes. You can select an image from your device. The image is displayed on the cartoon character's face.",
        },
        {
          question: "Is my photo uploaded to a server?",
          answer:
            "No. This version uses a browser-created image URL and processes the display locally. Your photo is not sent to a ToolsAB server.",
        },
        {
          question: "Does the game create a realistic 3D person?",
          answer:
            "No. It creates a stylized cartoon character and displays your selected photo on its face. It does not reconstruct a realistic 3D model.",
        },
        {
          question: "Can I play on my mobile phone?",
          answer:
            "Yes. The game supports modern mobile browsers, although performance depends on your device.",
        },
        {
          question: "Do I need to install anything?",
          answer:
            "No. Open the game page in a modern browser and play directly.",
        },
      ]}
      note="For entertainment only. Use photos you have permission to use. This game is not a medical or mental health treatment."
    />
  );
}
