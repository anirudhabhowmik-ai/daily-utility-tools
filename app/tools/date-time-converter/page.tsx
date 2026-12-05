
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import DateTimeConverter from "./DateTimeConverter";

export const metadata: Metadata = {
  title: "Date & Time Converter – Timestamp and Date Format Converter | ToolsAB",
  description:
    "Convert Unix timestamps, ISO 8601 dates, UTC dates, and time zones. Format dates, convert seconds to milliseconds, and copy results with this free online date and time converter.",
  alternates: {
    canonical: "/tools/date-time-converter",
  },
};

export default function DateTimeConverterPage() {
  return (
    <ToolLandingPage
      title="Date & Time Format Converter"
      summary="Convert dates, timestamps, and time zones into different formats. Convert Unix timestamps to readable dates, generate ISO 8601 strings, and format date and time values online."
      toolContent={<DateTimeConverter />}
      highlights={[
        "Convert Unix timestamps in seconds and milliseconds",
        "Convert ISO 8601 and common date-time strings",
        "Convert dates and times between supported time zones",
        "Generate UTC and readable date formats",
        "Create custom date and time formats",
        "Copy individual results or all converted formats",
        "Works directly in your browser without an external API",
      ]}
      steps={[
        "Enter a date, time, or Unix timestamp.",
        "Select the input format or use automatic detection.",
        "Choose the source time zone when your input has no UTC offset.",
        "Select the target time zone for the converted result.",
        "Click Convert date & time to generate the results.",
        "Copy the converted values individually or together.",
      ]}
      faqs={[
        {
          question: "What is a Unix timestamp?",
          answer:
            "A Unix timestamp represents the number of seconds elapsed since January 1, 1970, at 00:00:00 UTC. Some systems use milliseconds instead of seconds.",
        },
        {
          question: "What is the difference between Unix seconds and milliseconds?",
          answer:
            "Unix seconds generally contain 10 digits for contemporary dates, while Unix milliseconds generally contain 13 digits. Select the correct input format before converting.",
        },
        {
          question: "What is ISO 8601 date format?",
          answer:
            "ISO 8601 is an international date and time representation standard. An example is 2026-12-05T14:30:00Z, where Z indicates UTC.",
        },
        {
          question: "Can I convert a date from one time zone to another?",
          answer:
            "Yes. Choose the source and target time zones. For date-time input without a UTC offset, the source time zone determines how the entered clock time is interpreted.",
        },
        {
          question: "Can I create my own date format?",
          answer:
            "Yes. Enter a custom pattern using supported tokens such as YYYY, MM, DD, HH, mm, and ss to create your preferred date and time display.",
        },
        {
          question: "Does this converter require an API?",
          answer:
            "No. Date parsing, formatting, and time-zone conversion use JavaScript and the browser's built-in internationalization features.",
        },
        {
          question: "Why can the same date show different times?",
          answer:
            "A date and time can represent different clock readings in different time zones. UTC offsets and daylight-saving rules affect the displayed local time.",
        },
      ]}
      note="Automatic parsing of ambiguous date strings can vary between browsers. For reliable results, use ISO 8601 with Z or an explicit UTC offset, or select the appropriate input format and source time zone."
    />
  );
}
