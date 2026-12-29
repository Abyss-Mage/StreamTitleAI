import type { Metadata } from "next";
import { Onest, Outfit } from "next/font/google"; // downloaded at build time and served by us
import "./globals.css";
import AuthProvider from "@/components/AuthProvider";

const outfit = Outfit({ subsets: ["latin", "latin-ext"], variable: "--font-outfit" });
const onest = Onest({ subsets: ["latin", "latin-ext"], variable: "--font-onest" });

export const metadata: Metadata = {
  title: "StreamTitle.AI",
  description: "Titles, descriptions, tags and thumbnail plans for gaming creators.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="dark" className={`${outfit.variable} ${onest.variable}`}>
      <body>
        <AuthProvider>
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
