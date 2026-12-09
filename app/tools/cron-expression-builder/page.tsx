
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CronExpressionBuilder from "./CronExpressionBuilder";

export const metadata: Metadata = {
  title: "Free Cron Expression Builder – Create Cron Jobs Online | ToolsAB",
  description:
    "Create and validate cron expressions online with an easy cron expression builder. Use common scheduling presets, customize cron fields, and copy expressions instantly.",
  alternates: {
    canonical: "/tools/cron-expression-builder",
  },
};

export default function CronExpressionBuilderPage() {
  return (
    <ToolLandingPage
      toolContent={<CronExpressionBuilder />}
      title="Free Cron Expression Builder"
      summary="Create, customize, and validate cron expressions online. Build schedules for recurring tasks using an easy visual editor, explore common cron presets, and copy your expression instantly."
      highlights={[
        "Create standard five-field cron expressions.",
        "Customize minutes, hours, days, months, and weekdays.",
        "Choose from ready-made scheduling presets.",
        "Generate expressions for recurring automated tasks.",
        "Validate cron field values before copying.",
        "Use wildcards, ranges, lists, and step values.",
        "Parse existing cron expressions into editable fields.",
        "See your generated cron expression update instantly.",
        "View a basic human-readable schedule summary.",
        "Copy your expression with one click.",
        "Works directly in your browser.",
        "No registration or account required.",
        "Free to use on desktop, tablet, and mobile.",
      ]}
      steps={[
        "Choose a quick preset or start with the default schedule.",
        "Enter a value for the minute field.",
        "Set the hour when your task should run.",
        "Choose the day of the month.",
        "Select the month or use an asterisk for every month.",
        "Choose a weekday or use an asterisk for every day.",
        "Use supported cron syntax such as wildcards, ranges, lists, and steps.",
        "Review the generated expression and validation status.",
        "Copy the expression and use it in your scheduling environment.",
      ]}
      faqs={[
        {
          question: "What is a cron expression?",
          answer:
            "A cron expression is a scheduling format used to define when recurring tasks should run. It is commonly used by Unix-like systems, servers, automation tools, and job schedulers.",
        },
        {
          question: "What are the five fields in a cron expression?",
          answer:
            "A standard five-field cron expression contains minute, hour, day of month, month, and day of week, in that order.",
        },
        {
          question: "What does an asterisk (*) mean in cron?",
          answer:
            "An asterisk represents every allowed value for that field. For example, an asterisk in the minute field means every minute.",
        },
        {
          question: "What does */5 mean in cron?",
          answer:
            "The expression */5 means every five units in the selected field. For example, in the minute field, it means every five minutes.",
        },
        {
          question: "How do I schedule a task every day at midnight?",
          answer:
            "Use the expression 0 0 * * *. It schedules a task at midnight every day, according to the scheduler's configured timezone.",
        },
        {
          question: "How do I schedule a task every weekday at 9 AM?",
          answer:
            "Use 0 9 * * 1-5. This represents 9:00 AM from Monday through Friday in standard cron weekday numbering.",
        },
        {
          question: "Can I use this tool to validate an existing cron expression?",
          answer:
            "Yes. Enter a standard five-field expression in the existing-expression section. The builder checks its supported syntax and loads valid expressions into the editable fields.",
        },
        {
          question: "Does this tool support seconds?",
          answer:
            "No. This builder supports the standard five-field cron format. Some scheduling systems use six or seven fields, including seconds or years, and require a different format.",
        },
        {
          question: "Does the tool calculate the next execution time?",
          answer:
            "No. It creates and validates the expression format but does not calculate upcoming execution times. Actual execution also depends on the scheduler and its timezone configuration.",
        },
        {
          question: "Is this cron expression builder free?",
          answer:
            "Yes. You can create, edit, validate, and copy cron expressions for free without creating an account.",
        },
      ]}
      note="This tool validates standard five-field cron syntax. Cron implementations can differ in their supported extensions and scheduling behavior. Always check the documentation of your target scheduler and its configured timezone before deploying a schedule."
    />
  );
}
