
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import RoastMyProfile from "./RoastMyProfile";

export const metadata: Metadata = {
  title: "Roast My Profile - Funny Random Roast Generator | ToolsAB",
  description:
    "Try Roast My Profile, a free funny roast generator. Choose Friendly, Savage or Chaotic mode and generate five fresh jokes. No profile details or login required.",
  alternates: {
    canonical: "/tools/roast-my-profile",
  },
  openGraph: {
    title: "Roast My Profile - Funny Random Roast Generator",
    description:
      "Ready to get roasted? Choose your roast level and generate five funny roasts with this free online comedy tool.",
    url: "/tools/roast-my-profile",
    siteName: "ToolsAB",
    type: "website",
  },
};

export default function RoastMyProfilePage() {
  return (
    <ToolLandingPage
      toolContent={<RoastMyProfile />}
      title="Roast My Profile – Free Funny Roast Generator"
      summary="Ready for a little friendly humiliation? Choose your roast intensity and generate five funny random roasts. You can optionally upload a photo to preview it while using the tool. No name, bio, occupation, or other personal details are required."
      highlights={[
        "Generate five funny roasts with one click.",
        "Choose Friendly, Savage, or Chaotic roast intensity.",
        "Optionally upload a photo and see its preview.",
        "Copy or share your roast results.",
        "Generate again for a fresh set of jokes.",
        "No account, registration, or profile information required.",
        "Works directly in your browser without an AI API.",
      ]}
      steps={[
        "Open Roast My Profile on ToolsAB.",
        "Optionally upload a JPG, PNG, or WEBP photo. You can also use the tool without a photo.",
        "Choose Friendly, Savage, or Chaotic mode.",
        "Click the Roast Me Now button.",
        "Read your five random comedy roasts.",
        "Copy or share your results, or generate another set.",
      ]}
      faqs={[
        {
          question: "Do I need to enter my name or social media bio?",
          answer:
            "No. You do not need to enter your name, nickname, occupation, social media bio, hobbies, or any other profile information. Just choose a roast level and generate your jokes.",
        },
        {
          question: "Is uploading a photo compulsory?",
          answer:
            "No. Photo upload is completely optional. You can generate random roasts without uploading any image.",
        },
        {
          question: "Does this tool actually analyse my uploaded photo?",
          answer:
            "No. In the current version, the photo is only displayed as a local preview. The tool does not use AI or analyse the image. The roasts are randomly selected from built-in comedy collections.",
        },
        {
          question: "What are the three roast levels?",
          answer:
            "Friendly offers mild, playful jokes. Savage offers sharper comedy. Chaotic delivers more exaggerated and absurd jokes. Choose the level that suits your sense of humour.",
        },
        {
          question: "Will I get different roasts every time?",
          answer:
            "The tool selects five different jokes for each generation and avoids repeating individual jokes within a roast level until its collection has been used. After that, the collection starts a new cycle.",
        },
        {
          question: "Can I share my roast results?",
          answer:
            "Yes. Use Copy roasts to copy the results or Share roasts to open your device's supported sharing options. If sharing is unavailable, the tool will try to copy the results instead.",
        },
        {
          question: "Is Roast My Profile free?",
          answer:
            "Yes. The current version is free to use and does not require an account, registration, or API subscription.",
        },
      ]}
      note="This is a random comedy generator, not an AI photo-analysis service. Uploaded images are used only for a local preview in this version. The jokes are intended for entertainment."
    />
  );
}
