import type { Metadata } from "next";
import { Noto_Sans_Thai, Roboto } from "next/font/google";

import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

import "./globals.css";

// Variable fonts: any weight 100–900 without extra downloads.
const roboto = Roboto({
  variable: "--font-roboto",
  subsets: ["latin"],
});

// Roboto has no Thai glyphs, so Thai text falls through to Noto Sans Thai (see --font-sans).
const notoThai = Noto_Sans_Thai({
  variable: "--font-noto-thai",
  subsets: ["thai"],
});

export const metadata: Metadata = {
  title: { default: "Crux", template: "%s · Crux" },
  description: "Multi-asset portfolio and allocation manager. Find the crux of your portfolio.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${roboto.variable} ${notoThai.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider>{children}</TooltipProvider>
          <Toaster position="bottom-right" closeButton />
        </ThemeProvider>
      </body>
    </html>
  );
}
