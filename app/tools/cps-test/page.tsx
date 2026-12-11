
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CPSTest from "./CPSTest";

export const metadata: Metadata = {
  title: "Free CPS Test – Clicks Per Second Test Online | ToolsAB",
  description:
    "Test your clicking speed with our free CPS test. Measure clicks per second with 1, 5, 10 and 30-second tests and track your personal best score.",
  alternates: {
    canonical: "/tools/cps-test",
  },
};

export default function CPSTestPage() {
  return (
    <ToolLandingPage
      toolContent={<CPSTest />}
      title="Free CPS Test – Clicks Per Second Test"
      summary="Measure your clicking speed with a free online CPS test. Choose a test duration, click as quickly as possible and discover your clicks per second score."
      highlights={[
        "Test your clicking speed with 1, 5, 10 and 30-second challenges.",
        "See your live click count and countdown timer.",
        "Calculate your clicks per second automatically.",
        "Save your personal best score in your browser.",
        "Works on desktop and mobile devices.",
        "No registration or external service required.",
      ]}
      steps={[
        "Choose a test duration: 1, 5, 10 or 30 seconds.",
        "Click the Start Test button.",
        "Click the large test area as quickly as possible.",
        "Wait until the countdown reaches zero.",
        "View your total clicks and CPS score.",
      ]}
      faqs={[
        {
          question: "What is a CPS test?",
          answer:
            "A CPS test measures how many times you can click a mouse or touchscreen in one second. CPS stands for Clicks Per Second.",
        },
        {
          question: "How is clicks per second calculated?",
          answer:
            "Your CPS score is calculated by dividing your total clicks by the test duration in seconds. For example, 40 clicks in 5 seconds equals 8 CPS.",
        },
        {
          question: "Which test duration should I choose?",
          answer:
            "You can choose 1, 5, 10 or 30 seconds. Short tests measure quick bursts of clicking, while longer tests measure sustained clicking speed.",
        },
        {
          question: "Can I use this CPS test on mobile?",
          answer:
            "Yes. You can use the test on a touchscreen by tapping the large test area repeatedly.",
        },
        {
          question: "Does the CPS test save my score?",
          answer:
            "Your best CPS score is saved locally in your browser using local storage. It is not uploaded to a server.",
        },
        {
          question: "Is this CPS test free?",
          answer:
            "Yes. The CPS test is free to use and does not require an account or registration.",
        },
      ]}
      note="This tool measures clicking speed in your browser. Results may vary depending on your mouse, touchscreen, device and browser."
    />
  );
}
