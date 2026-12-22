import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Sans_Myanmar } from "next/font/google";
import "./globals.css";

import { ThemeProvider } from "@/components/theme/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { DesktopMenuBridge } from "@/components/desktop/desktop-menu-bridge";
import { DesktopUpdateNotice } from "@/components/desktop/desktop-update-notice";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Burmese text otherwise falls back to whatever the OS has (often a cramped or
// missing font, especially on Windows). next/font self-hosts the files at build time,
// so the desktop app has them offline. Not preloaded: only pages with Burmese text
// download it, and Geist still renders every Latin character first in the stack.
const notoSansMyanmar = Noto_Sans_Myanmar({
  variable: "--font-myanmar",
  subsets: ["myanmar"],
  weight: ["400", "600", "700"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "Mindmap",
  description: "A fast, keyboard-driven mindmapping app with autosave and sharing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} ${notoSansMyanmar.variable} antialiased`}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <TooltipProvider delayDuration={200}>
            {children}
            <Toaster />
            <DesktopMenuBridge />
            <DesktopUpdateNotice />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
