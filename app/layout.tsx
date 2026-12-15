import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { getSiteConfig } from "@/lib/config/site";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const displayFace = Bricolage_Grotesque({
  variable: "--font-display-face",
  subsets: ["latin"],
});

export function generateMetadata(): Metadata {
  const site = getSiteConfig();
  return {
    metadataBase: site.url,
    title: { default: `${site.name} — adresse e-mail temporaire`, template: `%s · ${site.name}` },
    description:
      "Créez une adresse e-mail temporaire ou un alias pour protéger votre adresse principale et tester vos propres applications.",
    applicationName: site.name,
    openGraph: { type: "website", locale: "fr_FR", siteName: site.name },
    twitter: { card: "summary" },
    formatDetection: { email: false, telephone: false, address: false },
  };
}

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f1e7" },
    { media: "(prefers-color-scheme: dark)", color: "#14131f" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const site = getSiteConfig();
  return (
    <html lang="fr" className={`${geistSans.variable} ${geistMono.variable} ${displayFace.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
          Aller au contenu
        </a>
        <SiteHeader siteName={site.name} />
        <div id="contenu" className="flex flex-1 flex-col">
          {children}
        </div>
        <SiteFooter siteName={site.name} />
      </body>
    </html>
  );
}
