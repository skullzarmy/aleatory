import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Anybody } from "next/font/google";
import { ServiceWorker } from "@/components/ServiceWorker";
import { ThemeProvider } from "@/components/themeProvider";
import { WalletProvider } from "@/context/WalletContext";
import { OffersProvider } from "@/context/OffersContext";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { MaintenanceBanner } from "@/components/layout/MaintenanceBanner";
import { getRehearsalNotice } from "@/components/layout/RehearsalBanner";
import { GenuaryBanner } from "@/components/layout/GenuaryBanner";
import { LineSync } from "@/components/layout/LineSync";
import { BRAND } from "@/lib/config";
import { eventWindowEndIso } from "@/lib/genuary-draw-core.mjs";
import { isWrappedOpen } from "@/lib/genuary-cup-visibility";
import { getGenuaryWindowStartIso } from "@/lib/genuary-store";

const anybody = Anybody({
    subsets: ["latin"],
    weight: ["400", "500", "600", "700"],
    display: "swap",
    adjustFontFallback: true,
});

export const metadata: Metadata = {
    metadataBase: new URL(BRAND.url),
    title: {
        default: `${BRAND.name}, ${BRAND.tagline}`,
        template: `%s · ${BRAND.name}`,
    },
    description: BRAND.description,
    openGraph: {
        type: "website",
        title: `${BRAND.name}`,
        description: BRAND.description,
        url: BRAND.url,
    },
    twitter: { card: "summary_large_image" },
    manifest: "/site.webmanifest",
    icons: {
        icon: [
            { url: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
            { url: "/favicon.svg", type: "image/svg+xml" },
        ],
        shortcut: "/favicon.ico",
        apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
    },
    appleWebApp: {
        title: BRAND.name,
        capable: true,
        statusBarStyle: "black-translucent",
    },
};

// Matches the app background so an install doesn't flash white before it starts.
export const viewport: Viewport = {
    themeColor: [
        { media: "(prefers-color-scheme: light)", color: "#fafafa" },
        { media: "(prefers-color-scheme: dark)", color: "#09090b" },
    ],
    colorScheme: "dark light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" className={anybody.className} suppressHydrationWarning>
            <body>
                <ThemeProvider
                    attribute="class"
                    defaultTheme="system"
                    enableSystem
                    disableTransitionOnChange
                >
                    <WalletProvider>
                        {/* Nested inside WalletProvider: offers are a view of one address and idle until there is one. */}
                        <OffersProvider>
                            <LineSync />
                            <div className="flex min-h-screen flex-col bg-background">
                                {/* WCAG 2.4.1 Bypass Blocks. Visible only when focused. */}
                                <a
                                    href="#main"
                                    className="sr-only rounded-md bg-background px-4 py-2 text-sm font-medium underline focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50"
                                >
                                    Skip to content
                                </a>
                                <MaintenanceBanner />
                                <GenuaryBanner
                                    rehearsalNotice={getRehearsalNotice()}
                                    endsAtMs={Date.parse(
                                        eventWindowEndIso(getGenuaryWindowStartIso()),
                                    )}
                                    ended={isWrappedOpen()}
                                />
                                <Header />
                                <main id="main" tabIndex={-1} className="flex-grow">
                                    {children}
                                </main>
                                <Footer />
                            </div>
                        </OffersProvider>
                    </WalletProvider>
                </ThemeProvider>
                <ServiceWorker />
            </body>
        </html>
    );
}
