import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-body",
  // Next.js has no size metrics for this font, so it cannot build a matched fallback.
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "EchoTwin Pro",
  description:
    "Photograph an echoey room, hear it fixed before you spend a dollar, and see the prediction checked against a real recording.",
};

export const viewport: Viewport = {
  themeColor: "#dce6ea",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={atkinson.variable}>
      <body>{children}</body>
    </html>
  );
}
