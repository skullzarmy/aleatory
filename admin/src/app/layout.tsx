import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { WalletProvider } from "@/context/WalletContext";
import { WalletBar } from "@/components/WalletBar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { RehearsalBanner } from "@/components/RehearsalBanner";
import { BRAND, NETWORK } from "@/lib/config";

export const metadata: Metadata = {
    title: BRAND.name,
    description: BRAND.description,
    robots: { index: false, follow: false, nocache: true },
    icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en">
            <body>
                <WalletProvider>
                    {/* 2.4.1 Bypass Blocks. */}
                    <a
                        href="#main"
                        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:border focus:border-line focus:bg-base focus:px-3 focus:py-2"
                    >
                        Skip to content
                    </a>

                    <RehearsalBanner />

                    <header className="border-b border-line">
                        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
                            <div className="flex flex-wrap items-center gap-4">
                                <div className="flex items-baseline gap-2.5">
                                    <Link href="/" className="font-semibold tracking-tight text-fg">
                                        {BRAND.name}
                                    </Link>
                                    <span
                                        className={`rounded-full border px-2 py-0.5 text-xs ${
                                            NETWORK === "mainnet"
                                                ? "border-warn/60 text-warn"
                                                : "border-line text-dim"
                                        }`}
                                    >
                                        {NETWORK}
                                    </span>
                                </div>
                                <nav
                                    aria-label="Console sections"
                                    className="flex items-center gap-3 text-sm"
                                >
                                    <Link
                                        href="/"
                                        className="rounded px-2 py-1 text-dim hover:bg-sunk hover:text-fg"
                                    >
                                        Contracts
                                    </Link>
                                    <Link
                                        href="/genuary"
                                        className="rounded px-2 py-1 text-dim hover:bg-sunk hover:text-fg"
                                    >
                                        Genuary 2027
                                    </Link>
                                </nav>
                            </div>
                            <div className="flex items-center gap-2">
                                <ThemeToggle />
                                <WalletBar />
                            </div>
                        </div>
                    </header>

                    <main id="main" className="mx-auto max-w-6xl px-4 py-8">
                        {children}
                    </main>
                </WalletProvider>
            </body>
        </html>
    );
}
