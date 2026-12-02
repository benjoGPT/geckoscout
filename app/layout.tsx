import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import Providers from "./providers";
import { SiteHeader } from "./ui";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "GeckoScout · long-tail Solana radar", template: "%s · GeckoScout" },
  description: "An autonomous AI agent that scouts long-tail Solana tokens, explains them in plain English, and keeps a public track record.",
};
export const viewport = { themeColor: "#07090e" };

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <Providers>
          <div className="credit"><div className="wrap">Built by&nbsp;<a href="https://benjobuilds.com" target="_blank" rel="noopener">@benjobuilds</a></div></div>
          <SiteHeader />
          {children}
        </Providers>
      </body>
    </html>
  );
}
