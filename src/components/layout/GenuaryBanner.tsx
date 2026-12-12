"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { GENUARY, formatTotalPoolLine } from "@/lib/genuary";
import { hashSeed, randomSeed, renderGenerativeSvg } from "@/lib/genuary-art";

const INITIAL_SWATCH_SEED = hashSeed("aleatory-genuary-2027-banner");

export function GenuaryBanner() {
    const pathname = usePathname();
    const [dismissed, setDismissed] = useState(false);
    const [swatchSeed, setSwatchSeed] = useState(INITIAL_SWATCH_SEED);

    useEffect(() => {
        setSwatchSeed(randomSeed());
        try {
            if (window.localStorage.getItem(GENUARY.bannerDismissKey) === "1") {
                setDismissed(true);
            }
        } catch {
            // Storage unavailable (private mode or blocked).
        }
    }, []);

    const swatchSvg = useMemo(
        () => renderGenerativeSvg(swatchSeed, { size: 32, strokeScale: 0.7 }),
        [swatchSeed],
    );

    if (
        dismissed ||
        pathname === "/" ||
        pathname === GENUARY.route ||
        pathname?.startsWith(`${GENUARY.route}/`)
    ) {
        return null;
    }

    function dismiss() {
        setDismissed(true);
        try {
            window.localStorage.setItem(GENUARY.bannerDismissKey, "1");
        } catch {
            // Storage unavailable.
        }
    }

    const totalPoolLine = formatTotalPoolLine();

    return (
        <aside
            aria-label={GENUARY.banner.label}
            className="border-b border-genuary/40 bg-genuary-soft/75 text-foreground"
        >
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 text-xs leading-relaxed sm:text-sm">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded border border-genuary/40 bg-card-background"
                        // Deterministic seeded SVG from genuary-art.ts.
                        dangerouslySetInnerHTML={{ __html: swatchSvg }}
                    />
                    <span className="rounded bg-genuary px-2 py-0.5 font-mono text-xs font-semibold text-genuary-foreground">
                        {GENUARY.banner.label}
                    </span>
                    <span>
                        {GENUARY.banner.text}
                        {totalPoolLine && (
                            <>
                                {" "}
                                <strong className="font-semibold">{totalPoolLine}.</strong>
                            </>
                        )}
                    </span>
                    <Link
                        href={GENUARY.route}
                        className="font-semibold text-genuary-soft-foreground underline underline-offset-4 hover:opacity-80"
                    >
                        {GENUARY.banner.cta}
                    </Link>
                </div>
                <button
                    type="button"
                    onClick={dismiss}
                    aria-label={GENUARY.banner.dismissLabel}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-genuary-soft-foreground transition-colors hover:bg-background/60"
                >
                    <X className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>
        </aside>
    );
}
