import type { Metadata } from "next";
import type { ReactNode } from "react";
import ToolLandingPage from "./ToolLandingPage";
import PlannedToolWorkspace from "./PlannedToolWorkspace";

export function plannedToolMetadata(title: string, slug: string): Metadata {
  return {
    title: `${title} | Free Online Tool | ToolsAB`,
    description: `Use the free ToolsAB ${title} online. Work with your input in a private browser workspace, then review and export your result.`,
    alternates: { canonical: `/tools/${slug}` },
    robots: { index: true, follow: true },
  };
}

export function PlannedToolPanel({ name }: { name: string }) {
  return <PlannedToolWorkspace toolName={name} />;
}

export default function PlannedToolPage({
  title,
  category,
  toolContent,
}: {
  title: string;
  category: string;
  toolContent: ReactNode;
}) {
  const summary = `Use the free ${title} in your browser. This focused ${category.toLowerCase()} tool is designed to give you useful results without an account or a separate software installation.`;

  return (
    <ToolLandingPage
      toolContent={toolContent}
      title={title}
      category={category}
      summary={summary}
      highlights={[
        "Use the interactive workspace above to process your input locally in this browser.",
        "Review your result before copying or downloading it.",
        "No account, installation, or server upload is required for the tool's core workflow.",
      ]}
      steps={[
        "Choose or enter the input requested by the workspace.",
        "Adjust the available options to fit your task.",
        "Run the tool and review its result.",
        "Copy or download the output when those actions are available.",
      ]}
      faqs={[
        {
          question: `Is ${title} free to use?`,
          answer: "Yes. This ToolsAB utility is free to use and does not require an account.",
        },
        {
          question: "Does this tool upload my input?",
          answer: "The workspace processes your input in your browser. This page does not send the tool's working data to an application server.",
        },
      ]}
      note="Results can vary by browser capabilities and input format. The workspace reports unsupported inputs and processing errors rather than silently substituting an output."
    />
  );
}
