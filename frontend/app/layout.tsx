import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "SoundSense AI — Audio Classification Platform",
  description:
    "AI-powered audio classification platform for Speech, Music, and Alarm recognition.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full bg-[#071426] text-[#F1F5F9]">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
