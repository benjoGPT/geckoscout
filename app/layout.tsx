import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import Providers from "./providers";
import { SiteHeader, SiteFooter } from "./ui";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "GeckoScout · Rug or Rocket", template: "%s · GeckoScout" },
  description: "A daily game on real Solana tokens: call Rug, Rocket or Chop, then see if you beat the Gecko, an AI agent playing blind on the same data.",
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
