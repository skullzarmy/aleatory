"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { ThemeToggle } from "@/components/themeToggle";
import { ConnectButton } from "./ConnectButton";
import { BRAND, NETWORK } from "@/lib/config";
import { lineForPath, type SiteLine } from "@/lib/lines";

// Manage lives in the account menu, not here: it's an account-scoped
// concern (generators this wallet administers), not site navigation.
//
// Providers is in the footer. The header is the paths people take, and the
// directory is reference: a piece links to the provider that rendered it, and
// an artist picks one inside the deploy form, so nobody arrives at the list on
// their way somewhere.
const NAV = [
    { href: "/genuary", label: "Genuary", weight: "font-bold" },
    { href: "/explore", label: "Explore" },
    { href: "/mints", label: "Mints" },
    { href: "/market", label: "Market" },
    { href: "/studio", label: "Studio" },
];

const STRIPE_CLASS: Record<SiteLine, string> = {
    collect: "bg-line-collect",
    make: "bg-line-make",
    genuary: "bg-genuary",
};

const ACTIVE_BAR_CLASS: Record<SiteLine, string> = {
    collect: "after:bg-line-collect",
    make: "after:bg-line-make",
    genuary: "after:bg-genuary",
};

function isHere(pathname: string, href: string) {
    return pathname === href || pathname.startsWith(`${href}/`);
}

export function Header() {
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const line = lineForPath(pathname);

    // Close the mobile menu on navigation, or it covers the page just requested.
    useEffect(() => setOpen(false), [pathname]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [open]);

    return (
        <header
            data-line={line ?? undefined}
            className={`sticky top-0 z-40 bg-background/80 backdrop-blur ${
                line ? "" : "border-b border-border"
            }`}
        >
            <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:h-20 sm:gap-6">
                {/* Two Logo instances, not one scaled by CSS: Logo sets its
                    size as an inline style, which a class can't override. */}
                <Link
                    href="/"
                    aria-label={`${BRAND.name}, home`}
                    className="shrink-0 transition-opacity hover:opacity-80"
                >
                    <span className="sm:hidden">
                        <Logo size={44} label="" />
                    </span>
                    <span className="hidden sm:inline-flex">
                        <Logo size={72} label="" />
                    </span>
                </Link>

                <nav
                    aria-label="Main"
                    className="hidden gap-4 text-sm text-muted-foreground md:flex"
                >
                    {NAV.map((item) => {
                        const here = isHere(pathname, item.href);
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                aria-current={here ? "page" : undefined}
                                className={`relative inline-flex items-center py-1 transition-colors hover:text-foreground ${
                                    item.weight ?? (here ? "font-semibold" : "")
                                } ${
                                    here
                                        ? `text-foreground after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full ${
                                              line ? ACTIVE_BAR_CLASS[line] : "after:bg-foreground"
                                          }`
                                        : ""
                                }`}
                            >
                                {item.label}
                            </Link>
                        );
                    })}
                </nav>

                <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
                    {NETWORK !== "mainnet" && (
                        <span className="shrink-0 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                            {NETWORK}
                        </span>
                    )}
                    {/* Unlike the theme toggle, the network badge stays visible at every
                        width: which chain you're about to sign against isn't a preference. */}
                    <span className="hidden md:inline-flex">
                        <ThemeToggle />
                    </span>
                    <ConnectButton />

                    <button
                        type="button"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        aria-controls="mobile-nav"
                        aria-label={open ? "Close menu" : "Open menu"}
                        className="-mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
                    >
                        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                    </button>
                </div>
            </div>

            {open && (
                <nav
                    id="mobile-nav"
                    aria-label="Main"
                    className="border-t border-border bg-background md:hidden"
                >
                    <ul className="mx-auto max-w-7xl px-2 py-2">
                        {NAV.map((item) => {
                            const here = isHere(pathname, item.href);
                            return (
                                <li key={item.href}>
                                    <Link
                                        href={item.href}
                                        aria-current={here ? "page" : undefined}
                                        className={`flex min-h-[44px] items-center rounded-md px-3 text-base transition-colors hover:bg-accent ${
                                            item.weight ?? (here ? "font-semibold" : "")
                                        } ${
                                            here
                                                ? "border-l-[3px] border-line-active text-foreground"
                                                : "text-muted-foreground"
                                        }`}
                                    >
                                        {item.label}
                                    </Link>
                                </li>
                            );
                        })}
                        <li className="mt-2 flex items-center justify-between border-t border-border px-3 pt-3">
                            <span className="text-sm text-muted-foreground">Theme</span>
                            <ThemeToggle />
                        </li>
                    </ul>
                </nav>
            )}
            {line && (
                <div
                    aria-hidden="true"
                    data-line-stripe={line}
                    className={`h-[3px] w-full ${STRIPE_CLASS[line]}`}
                />
            )}
        </header>
    );
}
