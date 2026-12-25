"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@/context/WalletContext";
import { GENUARY_DAYS } from "@/lib/genuary";
import {
    type GenuaryNavFlags,
    type GenuaryNavLink,
    type OwnCard,
    genuaryNavTabs,
    genuaryRulesLinks,
    isGenuaryRulesPath,
} from "@/lib/genuary-nav";
import { daysStamped } from "@/lib/genuary-stamp-progress";
import { useStampProgress } from "./useStampProgress";

const SCROLL_ROW =
    "flex min-w-0 snap-x items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Scrolls the active link of a sideways row into view, without moving the page. */
function useCenterActive(pathname: string | null) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const row = ref.current;
        if (!row || row.scrollWidth <= row.clientWidth) return;
        const active = row.querySelector<HTMLElement>('[aria-current="page"]');
        if (!active) return;
        const rowBox = row.getBoundingClientRect();
        const box = active.getBoundingClientRect();
        row.scrollLeft += box.left - rowBox.left - (row.clientWidth - box.width) / 2;
    }, [pathname]);
    return ref;
}

function TabLink({ link }: { link: GenuaryNavLink }) {
    return (
        <Link
            href={link.href}
            aria-current={link.active ? "page" : undefined}
            className={`relative inline-flex h-12 shrink-0 snap-start items-center whitespace-nowrap rounded-sm px-3 transition-colors ${FOCUS} ${
                link.active
                    ? "text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-genuary"
                    : "text-muted-foreground hover:text-foreground"
            }`}
        >
            {link.label}
            {link.stampedDays !== undefined && (
                <span className="ml-2 rounded-full border border-genuary/50 bg-genuary-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none tabular-nums text-genuary-soft-foreground">
                    <span aria-hidden>
                        {link.stampedDays}/{GENUARY_DAYS}
                    </span>
                    <span className="sr-only">
                        {link.stampedDays} of {GENUARY_DAYS} days stamped
                    </span>
                </span>
            )}
        </Link>
    );
}

function HowToEnterLink({ className }: { className: string }) {
    return (
        <Link
            href="/genuary#how-to-enter"
            className={`min-h-[32px] shrink-0 snap-start items-center justify-center whitespace-nowrap rounded-md bg-genuary px-3 py-1.5 text-xs font-semibold text-genuary-foreground transition-opacity hover:opacity-90 ${FOCUS} ${className}`}
        >
            How to enter
        </Link>
    );
}

/** The bar itself, given a path. Rendered by `GenuaryNav` and by tests. */
export function GenuaryNavView({
    pathname,
    showCup,
    showRules,
    showWrapped,
    ownCard = null,
}: GenuaryNavFlags & { pathname: string | null; ownCard?: OwnCard | null }) {
    const flags = { showCup, showRules, showWrapped };
    const tabs = genuaryNavTabs(pathname, flags, ownCard);
    const rulesLinks = isGenuaryRulesPath(pathname) ? genuaryRulesLinks(pathname, flags) : null;
    const tabsRef = useCenterActive(pathname);
    const rulesRef = useCenterActive(pathname);

    return (
        <>
            <div
                data-genuary-nav=""
                className="sticky top-[67px] z-30 border-b border-genuary/30 bg-genuary-soft/60 backdrop-blur sm:top-[83px]"
            >
                <div className="mx-auto flex h-12 max-w-7xl items-center gap-2 px-4 sm:gap-4">
                    <Link
                        href="/genuary"
                        className={`shrink-0 rounded-sm font-mono text-xs font-semibold uppercase tracking-wider text-genuary ${FOCUS}`}
                    >
                        Genuary 2027
                    </Link>
                    <nav aria-label="Genuary 2027" className="min-w-0 flex-1">
                        <div ref={tabsRef} className={`${SCROLL_ROW} text-sm font-medium`}>
                            {tabs.map((tab) => (
                                <TabLink key={tab.label} link={tab} />
                            ))}
                            <HowToEnterLink className="ml-2 inline-flex sm:hidden" />
                        </div>
                    </nav>
                    <HowToEnterLink className="hidden sm:inline-flex" />
                </div>
            </div>
            {rulesLinks && (
                <div className="border-b border-border">
                    <nav aria-label="Genuary 2027 rules" className="mx-auto max-w-7xl px-4">
                        <div ref={rulesRef} className={`${SCROLL_ROW} gap-1 text-sm`}>
                            {rulesLinks.map((link) => (
                                <Link
                                    key={link.href}
                                    href={link.href}
                                    aria-current={link.active ? "page" : undefined}
                                    className={`relative inline-flex h-10 shrink-0 snap-start items-center whitespace-nowrap rounded-sm px-3 transition-colors ${FOCUS} ${
                                        link.active
                                            ? "font-medium text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-genuary"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {link.label}
                                </Link>
                            ))}
                        </div>
                    </nav>
                </div>
            )}
        </>
    );
}

/** One shared bar for every Genuary 2027 page, active state from the URL. */
export function GenuaryNav(props: GenuaryNavFlags) {
    const pathname = usePathname();
    const { address } = useWallet();
    const progress = useStampProgress(address);
    const ownCard = address
        ? { wallet: address, stampedDays: progress && daysStamped(progress) }
        : null;
    return <GenuaryNavView pathname={pathname} ownCard={ownCard} {...props} />;
}
