import type { Metadata } from "next";

import { LandingPage } from "@/components/LandingPage";

export const metadata: Metadata = {
  title: "OmniTrade",
  description:
    "Quant stock research with multi-horizon signals, scoring, outcome tracking, and shadow-mode calibration on yfinance, Finnhub, SEC EDGAR, and FRED."
};

export default function HomePage() {
  return <LandingPage />;
}
