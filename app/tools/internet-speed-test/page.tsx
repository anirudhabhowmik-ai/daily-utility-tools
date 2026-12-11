
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import InternetSpeedTest from "./InternetSpeedTest";

export const metadata: Metadata = {
  title: "Free Internet Speed Test – Check Download & Upload Speed | ToolsAB",
  description:
    "Test your internet connection online. Check download speed, upload speed, ping and jitter with this free browser-based internet speed checker.",
  alternates: {
    canonical: "https://toolsab.com/tools/internet-speed-test",
  },
};

export default function InternetSpeedTestPage() {
  return (
    <ToolLandingPage
      toolContent={<InternetSpeedTest />}
      title="Free Online Internet Speed Test"
      summary="Check how fast your internet connection is with a browser-based speed test. Measure download speed, upload speed, ping and jitter to understand your connection's performance."
      highlights={[
        "Measure internet download speed in Mbps.",
        "Check upload speed for sending data online.",
        "Measure idle ping and connection jitter.",
        "Run the test directly in your web browser.",
        "No account or software installation required.",
        "Use the test again to compare connection results.",
      ]}
      steps={[
        "Open the Internet Speed Test tool.",
        "Click Start Speed Test to begin measuring your connection.",
        "Wait while the tool checks latency, download and upload performance.",
        "Review your results after the test finishes.",
      ]}
      faqs={[
        {
          question: "What does an internet speed test measure?",
          answer:
            "An internet speed test measures how quickly your connection can download and upload data. It can also measure latency and jitter, which help describe how responsive and consistent your connection is.",
        },
        {
          question: "What is download speed?",
          answer:
            "Download speed measures how quickly data travels from a remote server to your device. It affects activities such as browsing websites, streaming videos and downloading files.",
        },
        {
          question: "What is upload speed?",
          answer:
            "Upload speed measures how quickly your device sends data to a remote server. It is useful for understanding performance during video calls, file uploads and online backups.",
        },
        {
          question: "What is ping in an internet speed test?",
          answer:
            "Ping is a measurement of the time taken for a request to reach a test server and receive a response. It is displayed in milliseconds. Lower latency generally means a more responsive connection.",
        },
        {
          question: "What is jitter?",
          answer:
            "Jitter describes variation in measured latency. A connection with lower jitter tends to have more consistent response times, which is useful for video calls, gaming and other real-time activities.",
        },
        {
          question: "Why do speed test results change?",
          answer:
            "Results can change because of Wi-Fi signal strength, network congestion, VPN usage, other devices using the connection, browser performance and the distance or routing to the test server.",
        },
        {
          question: "Does this internet speed test use an external server?",
          answer:
            "Yes. The test exchanges measurement data with Cloudflare's speed-test network. Cloudflare may collect measurement results to calculate aggregated insights about internet connection quality.",
        },
        {
          question: "Does this tool upload my personal files?",
          answer:
            "No. The tool sends test data to measure upload performance. It does not select or upload your personal documents, photos or other files.",
        },
      ]}
      note="This tool measures your connection to Cloudflare's test network, not every possible route across the internet. Results are estimates and may differ from tests run by your internet provider or other services."
    />
  );
}
