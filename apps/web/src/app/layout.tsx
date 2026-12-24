import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import { Providers } from "./providers";

// A friendly rounded face; the twiggy-warm theme reads it through --font-twiggy.
const nunito = Nunito({ subsets: ["latin"], variable: "--font-twiggy", display: "swap" });

export const metadata: Metadata = {
  title: "Twiggy Genie · order food with AI",
  description: "Genie finds and orders food for you, inside your diet, allergies and budget.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={nunito.variable}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
