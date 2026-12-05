import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CurrencyConverter from "./CurrencyConverter";

export const metadata: Metadata = {
  title: "Currency Converter – Check Reference Exchange Rates | ToolsAB",
  description: "Convert currencies with reference exchange rates from Frankfurter. See the rate date, convert common currencies, and review transparent rate limitations.",
  alternates: { canonical: "/tools/currency-converter" },
};

export default function CurrencyConverterPage() {
  return <ToolLandingPage title="Currency Converter" category="Money & finance" toolContent={<CurrencyConverter />}
    summary="Convert an amount between supported currencies using the latest reference rates published by Frankfurter. The result includes its rate date so you can judge whether it is current enough for your needs."
    highlights={["Convert common and supported world currencies", "See the reference rate and its publication date", "Swap the source and destination currencies", "Use decimal amounts and copy the converted total", "No account or API key is required"]}
    steps={["Enter a positive amount.", "Choose the currency to convert from and to.", "Select Convert currency to request the latest available reference rate.", "Review the converted amount and rate date; copy the total if useful."]}
    faqs={[
      { question: "Where do the exchange rates come from?", answer: "The tool requests public reference data from the Frankfurter API, which provides rates published by reference institutions. The API response date is shown with each conversion." },
      { question: "Are these rates guaranteed for a purchase or transfer?", answer: "No. A bank, card network, exchange counter, or money-transfer service can use a different rate and charge fees. Check the provider's final quote before making a transaction." },
      { question: "Why is a rate not available?", answer: "The service may be temporarily unreachable or may not have a supported rate for the selected pair. Check your connection or try another currency pair later." },
      { question: "Is my amount stored or sent to an account?", answer: "The amount is used in your browser to calculate the result. Currency-pair codes are sent to Frankfurter for the rate lookup; do not treat this as a financial quote or transaction." },
    ]}
    note="This tool requires an internet connection to retrieve currency data. Rates are reference values and may be delayed; availability depends on the Frankfurter API. Confirm rates and fees with your financial provider before transacting." />;
}
