import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CoinFlip from "./CoinFlip";

export const metadata: Metadata = {
  title: "Free Online Coin Flip – Heads or Tails Randomizer | ToolsAB",
  description: "Flip a virtual coin in batches, compare observed rates with fair 50/50 odds, track streaks, and export results locally.",
  alternates: { canonical: "/tools/coin-flip" },
};

export default function CoinFlipPage() {
  return (
    <ToolLandingPage
      title="Coin Flip"
      category="Everyday Tools"
      summary="Flip a virtual coin once or run up to 1,000 tosses. See each outcome, streaks, and observed heads rate alongside the fair 50/50 probability."
      toolContent={<CoinFlip />}
      highlights={[
        "Flip once or choose any batch size from 1 to 1,000.",
        "See heads and tails totals, current and longest streaks, and recent batches.",
        "Compare observed rates with fair-coin probability and export a batch as CSV.",
        "Random results are generated locally with browser cryptographic randomness.",
      ]}
      steps={[
        "Choose the number of flips with the slider.",
        "Select Flip coin or Flip coins to run the tosses.",
        "Review the outcomes and streaks, then export the batch or inspect recent totals.",
      ]}
      faqs={[
        {
          question: "Can I flip more than one coin at a time?",
          answer: "Yes. Choose up to 1,000 flips in a run. The individual outcomes, totals, and streak calculations all cover the full batch.",
        },
        {
          question: "Is the coin flip fair?",
          answer: "Each toss independently has a 50% chance of heads and a 50% chance of tails. Browser cryptographic randomness selects the outcomes; actual batches may differ from the expected split.",
        },
        {
          question: "Does the tool save my results?",
          answer: "No. Flip counts and outcomes stay in the current browser page and are not sent to a server.",
        },
      ]}
      note="A fair coin's 50/50 probability describes each toss, not a guarantee of evenly split batches. Recent history and streaks describe observed results only and do not predict future tosses."
    />
  );
}
