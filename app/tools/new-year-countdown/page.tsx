import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import NewYearCountdown from "./NewYearCountdown";

export const metadata: Metadata = {
  title: "New Year Countdown – Live Local Time Until January 1 | ToolsAB",
  description: "Watch a live days, hours, minutes, and seconds countdown to the next New Year, calculated for your device's local time zone.",
  alternates: { canonical: "/tools/new-year-countdown" },
};

export default function NewYearCountdownPage() {
  return <ToolLandingPage title="New Year Countdown" category="Time & date" toolContent={<NewYearCountdown />}
    summary="See how much time remains until midnight at the start of the next calendar year. The countdown updates every second and follows your device’s local time zone."
    highlights={["Live days, hours, minutes, and seconds display", "Automatically targets the next January 1", "Uses the device’s local time zone", "Copy the current countdown text", "No account, notifications, or network request"]}
    steps={["Open the countdown to display the time remaining.", "Check that your device clock and time zone are set correctly.", "Use Copy countdown to share the current approximate time remaining."]}
    faqs={[
      { question: "Does the countdown use my local time?", answer: "Yes. It targets midnight on January 1 according to the time zone configured on your device." },
      { question: "Will it roll over to the next year?", answer: "Yes. Once the local New Year begins, the component recalculates and counts down to January 1 of the following year." },
      { question: "Why might the countdown be a little inaccurate?", answer: "It relies on your device clock and browser timers. A clock set incorrectly or a suspended browser tab can make the displayed countdown drift or pause temporarily." },
      { question: "Is my location collected?", answer: "No location is requested. The browser uses its configured local time zone to calculate the countdown." },
    ]}
    note="The countdown is for display and celebration, not a precision timing instrument. Browser scheduling and your device’s clock can affect its accuracy, especially while the page is in the background." />;
}
