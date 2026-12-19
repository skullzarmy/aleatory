"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

const BANNER_DISMISS_KEY = "aleatory:genuary-2027-banner-dismissed";

/**
 * Sitewide Genuary bar rendered on non-home, non-Genuary routes.
 * Server-rendered so pages like `/explore` reserve its height on first paint (0 CLS),
 * and kept self-contained so it adds under 1 KB to the shared layout bundle.
 */
export function GenuaryBanner() {
    const pathname = usePathname();
    const [dismissed, setDismissed] = useState(false);

    useEffect(() => {
        try {
            if (window.localStorage.getItem(BANNER_DISMISS_KEY) === "1") {
                setDismissed(true);
            }
        } catch {
            // Storage unavailable (private mode or blocked).
        }
    }, []);

    if (
        dismissed ||
        pathname === "/" ||
        pathname === "/genuary" ||
        pathname?.startsWith("/genuary/")
    ) {
        return null;
    }

    function dismiss() {
        setDismissed(true);
        try {
            window.localStorage.setItem(BANNER_DISMISS_KEY, "1");
        } catch {
            // Storage unavailable.
        }
    }

    return (
        <aside
            aria-label="Genuary 2027"
            className="border-b border-genuary/40 bg-genuary-soft/75 text-foreground"
        >
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 text-xs leading-relaxed sm:text-sm">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded border border-genuary/40 bg-card-background"
                    >
                        <svg viewBox="0 0 32 32" width="28" height="28" fill="none">
                            <circle cx="11" cy="11" r="6" fill="#d94416" opacity="0.85" />
                            <circle cx="21" cy="21" r="7" fill="#1f2937" opacity="0.7" />
                            <path d="M5 24 L27 8" stroke="#d94416" strokeWidth="1.5" />
                        </svg>
                    </span>
                    <span className="rounded bg-genuary px-2 py-0.5 font-mono text-xs font-semibold text-genuary-foreground">
                        Genuary 2027
                    </span>
                    <span>
                        A new generative art prompt every day in January on Tezos.{" "}
                        <strong className="font-semibold">3,400 XTZ in prizes.</strong>
                    </span>
                    <Link
                        href="/genuary"
                        className="font-semibold text-genuary-soft-foreground underline underline-offset-4 hover:opacity-80"
                    >
                        Tell me more
                    </Link>
                </div>
                <button
                    type="button"
                    onClick={dismiss}
                    aria-label="Dismiss Genuary 2027 banner"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-genuary-soft-foreground transition-colors hover:bg-background/60"
                >
                    <X className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>
        </aside>
    );
}
