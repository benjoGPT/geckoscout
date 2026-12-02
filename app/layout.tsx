import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import Providers from "./providers";
import { SiteHeader, SiteFooter } from "./ui";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "GeckoScout · long-tail Solana radar", template: "%s · GeckoScout" },
  description: "An autonomous AI agent that scouts long-tail Solana tokens, explains them in plain English, and keeps a public track record.",
};
export const viewport = {
  themeColor: [{ media: "(prefers-color-scheme: dark)", color: "#08090d" }, { media: "(prefers-color-scheme: light)", color: "#fafafa" }],
};
// Apply a saved light/dark choice before first paint (no flash). Without one, CSS follows the OS setting.
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>
        <Providers>
          <SiteHeader />
          {children}
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
