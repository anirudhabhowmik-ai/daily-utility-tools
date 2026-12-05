import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import SqlFormatter from "./SqlFormatter";

export const metadata: Metadata = {
  title: "SQL Formatter Online | ToolsAB",
  description: "Format common SQL clauses locally with configurable indentation, keyword casing, boolean line breaks, and leading or trailing comma layout.",
  alternates: { canonical: "/tools/sql-formatter" },
};

export default function Page() {
  return <ToolLandingPage toolContent={<SqlFormatter />} title="SQL Formatter" category="Developer Tools" summary="Reformat common SQL statements with selectable indentation, keyword casing, boolean-clause line breaks, and leading or trailing comma style." highlights={["Place common query clauses on separate lines.", "Control indentation, keyword case, AND/OR breaks, and comma placement.", "Copy or download formatted SQL without executing a query."]} steps={["Paste SQL into the editor.", "Choose formatting preferences for indentation, commas, and keywords.", "Format the query and inspect the result.", "Copy or download the SQL for your editor."]} faqs={[{ question: "Does this formatter execute or validate SQL?", answer: "No. It does not connect to a database, execute queries, or validate syntax." }, { question: "Which SQL dialects are supported?", answer: "The lightweight tokenizer recognizes common SQL clauses, not a complete SQL grammar or a specific vendor dialect." }]} note="Review complex vendor-specific syntax and carefully quoted identifiers after formatting. Processing is local, but formatting is not a dialect-aware parse." />;
}
