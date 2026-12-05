import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import OnlineAlarmClock from "./OnlineAlarmClock";

export const metadata: Metadata = {
  title: "Free Online Alarm Clock – Local & Weekly Alarms | ToolsAB",
  description: "Set local one-time or weekly alarms, enable sound by user action, snooze or stop alerts, and optionally allow notifications.",
  alternates: { canonical: "/tools/online-alarm-clock" },
};

export default function OnlineAlarmClockPage() {
  return (
    <ToolLandingPage
      title="Online Alarm Clock"
      category="Everyday Tools"
      summary="Set one-time or weekday alarms using your device&apos;s local time. Enable sound and notification permissions explicitly; schedules stay in this browser."
      toolContent={<OnlineAlarmClock />}
      highlights={[
        "Create named one-time alarms and weekly repeating alarms.",
        "Enable audible alerts with a user action, and request desktop notifications only if you choose.",
        "Stop a ringing alarm, snooze it for five minutes, or pause, resume, and remove schedules.",
        "Alarm schedules are saved in this browser rather than uploaded to an account.",
      ]}
      steps={[
        "Enter an alarm name, choose a local time, and select a date for a one-time alarm.",
        "For a repeating alarm, select one or more weekdays.",
        "Choose Add alarm and keep this page open. Enable sound and request notifications separately if desired.",
        "Stop a ringing alarm or snooze it for five minutes; manage schedules in the list.",
      ]}
      faqs={[
        {
          question: "Will an alarm ring if I close this page?",
          answer: "No. The alarm checks run in this open page. The browser must remain open and active enough to run its timers; closing or suspending the page can prevent an alarm from ringing.",
        },
        {
          question: "Does the alarm sound automatically?",
          answer: "No. Click Enable sound in this page first so the browser can unlock audio. If sound is unavailable when an alarm triggers, the tool clearly reports that it is showing a visual alert only.",
        },
        {
          question: "Are notifications enabled automatically?",
          answer: "No. You must request browser notification permission yourself. Notifications are attempted only after permission is granted and only when an alarm fires while this page is open.",
        },
        {
          question: "Do alarms use my local time?",
          answer: "Yes. Alarm times, dates, and the clock display use your device's local time zone. A repeated alarm scheduled at a wall-clock time that does not exist during a daylight-saving change may be skipped for that occurrence.",
        },
        {
          question: "Where are my alarm schedules saved?",
          answer: "Schedules are stored in this browser's local storage on this device. Clearing site data or using a different browser can remove or hide them.",
        },
      ]}
      note="Browser alarms are not a replacement for a device's built-in clock alarm: operating-system power saving, suspended tabs, browser permissions, or unavailable audio can delay or prevent an alert. Test the page with sound enabled before relying on it."
    />
  );
}
