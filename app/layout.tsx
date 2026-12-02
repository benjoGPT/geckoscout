import Providers from "./providers";
export const metadata = { title: "GeckoScout" };
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#0b0f14", color: "#e6edf3", fontFamily: "system-ui" }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
