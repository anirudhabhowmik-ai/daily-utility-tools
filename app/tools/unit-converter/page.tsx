import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import UnitConverter from "./UnitConverter";

export const metadata: Metadata = {
  title: "Unit Converter – Length, Mass, Temperature & More | ToolsAB",
  description: "Convert length, mass, temperature, volume, area, speed, and data units with clear units and locally calculated results.",
  alternates: { canonical: "/tools/unit-converter" },
};

export default function UnitConverterPage() {
  return <ToolLandingPage title="Unit Converter" category="Measurement & conversions" toolContent={<UnitConverter />}
    summary="Convert measurements between familiar metric and US customary units, or switch between temperature scales and data-size conventions. Choose a category, enter a value, and see the result as you work."
    highlights={["Seven categories: length, mass, temperature, volume, area, speed, and data", "Swap source and destination units quickly", "Distinguish decimal data units from binary units", "Validate numeric input and impossible temperatures", "Convert entirely in the browser without an account"]}
    steps={["Choose the measurement category.", "Enter a number and select its source unit.", "Choose the destination unit; the converted value updates automatically.", "Copy the result or swap units to convert in the other direction."]}
    faqs={[
      { question: "Which unit categories are included?", answer: "Length, mass, temperature, volume, area, speed, and data are available. Each category contains a practical selection of common units." },
      { question: "What is the difference between MB and MiB?", answer: "A decimal megabyte (MB) is 1,000,000 bytes. A mebibyte (MiB) is 1,048,576 bytes, based on powers of 1024." },
      { question: "Are cooking-volume conversions exact?", answer: "The converter uses defined US customary volume equivalents. Recipes may use regional cup or spoon sizes, so treat kitchen conversions as approximate where precision matters." },
      { question: "Does the tool send my measurements anywhere?", answer: "No. Unit calculations run locally in your browser and are not submitted to a conversion service." },
    ]}
    note="Results are mathematical unit conversions and may not replace an instrument reading, engineering specification, or jurisdiction-specific definition. Some practical measurements are rounded for display." />;
}
