
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CountryTimeFinder from "./CountryTimeFinder";

export const metadata: Metadata = {
  title: "Country Time Finder – Current Time Around the World | ToolsAB",
  description:
    "Find the current local time in cities around the world. Compare time zones, search countries, switch between 12-hour and 24-hour formats, and save favorite locations.",
  alternates: {
    canonical: "/tools/country-time-finder",
  },
};

export default function CountryTimeFinderPage() {
  return (
    <ToolLandingPage
      title="Country Time Finder"
      summary="Check the current time in cities around the world. Search locations, compare multiple time zones, and save your favorite cities with this free online world clock."
      toolContent={<CountryTimeFinder />}
      highlights={[
        "Check live local times in major cities worldwide",
        "Compare multiple cities in one view",
        "Switch between 12-hour and 24-hour formats",
        "Save favorite locations in your browser",
        "Automatic daylight saving time adjustments",
        "No registration or external time API required",
      ]}
      steps={[
        "Search for a city, country, or time zone.",
        "Select Add to include a location in your comparison.",
        "View its current local time, date, and UTC offset.",
        "Add more cities to compare their local times.",
        "Use the star icon to save favorite locations.",
      ]}
      faqs={[
        {
          question: "How can I find the current time in another country?",
          answer:
            "Search for a city or country in the Country Time Finder. Add a matching city to see its current local time, date, and UTC offset.",
        },
        {
          question: "Can I compare the time in multiple countries?",
          answer:
            "Yes. Add multiple cities to the comparison area to view their local times together.",
        },
        {
          question: "Does this tool automatically handle daylight saving time?",
          answer:
            "Yes. The tool uses the browser's international time-zone formatting support and the selected city's IANA time zone. Locations that observe daylight saving time are displayed according to the browser's time-zone data.",
        },
        {
          question: "Can I switch between 12-hour and 24-hour time?",
          answer:
            "Yes. Use the 12h and 24h controls to change the time display format.",
        },
        {
          question: "Are my favorite cities saved?",
          answer:
            "Favorite city selections are saved in your browser's local storage. They are not uploaded to a server.",
        },
        {
          question: "Does the Country Time Finder need an API?",
          answer:
            "No. Time formatting and time-zone conversion are handled by your browser using the built-in Internationalization API.",
        },
        {
          question: "Does this tool include every city in the world?",
          answer:
            "No. It currently includes a selection of major international cities. The list can be expanded with additional locations.",
        },
      ]}
      note="Time-zone results depend on the time-zone data supported by your browser and operating system. This tool currently covers a selection of major cities, not every location worldwide."
    />
  );
}
