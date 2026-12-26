"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

const BANNER_DISMISS_KEY = "aleatory:genuary-2027-banner-dismissed";

const REHEARSAL_CHIP =
    "shrink-0 rounded bg-amber-900 px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-amber-50 dark:bg-amber-300 dark:text-amber-950";

/**
 * Sitewide Genuary bar rendered on non-home, non-Genuary routes.
 * Server-rendered so pages like `/explore` reserve its height on first paint (0 CLS),
 * and kept self-contained so it adds under 1 KB to the shared layout bundle.
 *
 * It is the one bar above the header. During a rehearsal it carries the
 * rehearsal notice too: as a chip beside the Genuary line, or as the whole bar
 * where the Genuary line is hidden or dismissed.
 */
export function GenuaryBanner({
    rehearsalNotice = null,
    endsAtMs,
    ended: endedAtRender,
}: {
    rehearsalNotice?: string | null;
    /** When the event is over, for a page rendered before it was. */
    endsAtMs: number;
    ended: boolean;
}) {
    const pathname = usePathname();
    const [ended, setEnded] = useState(endedAtRender);
    const [dismissed, setDismissed] = useState(false);

    useEffect(() => {
        if (Date.now() >= endsAtMs) setEnded(true);
        try {
            if (window.localStorage.getItem(BANNER_DISMISS_KEY) === "1") {
                setDismissed(true);
            }
        } catch {
            // Storage unavailable (private mode or blocked).
        }
    }, [endsAtMs]);

    const showGenuary = !(
        dismissed ||
        pathname === "/" ||
        pathname === "/genuary" ||
        pathname?.startsWith("/genuary/")
    );

    if (!showGenuary) {
        if (!rehearsalNotice) return null;
        return (
            <aside
                aria-label="Rehearsal mode"
                className="w-full border-b border-amber-700/40 bg-amber-100 text-amber-950 dark:border-amber-400/40 dark:bg-amber-950 dark:text-amber-100"
            >
                <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-4 py-1.5 text-center text-xs font-medium leading-snug sm:text-sm">
                    <span className={REHEARSAL_CHIP}>Rehearsal</span>
                    <span>{rehearsalNotice}</span>
                </div>
            </aside>
        );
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
                    {rehearsalNotice && (
                        <span className={REHEARSAL_CHIP} title={rehearsalNotice}>
                            Rehearsal
                            <span className="sr-only">: {rehearsalNotice}</span>
                        </span>
                    )}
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
                        {ended ? (
                            "Genuary 2027 is a wrap."
                        ) : (
                            <>
                                A new generative art theme every day in January on Tezos.{" "}
                                <strong className="font-semibold">
                                    3,400<span className="xtz">&nbsp;XTZ</span> in prizes.
                                </strong>
                            </>
                        )}
                    </span>
                    <Link
                        href="/genuary"
                        className="font-semibold text-genuary-soft-foreground underline underline-offset-4 hover:opacity-80"
                    >
                        {ended ? "See the winners" : "Tell me more"}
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
