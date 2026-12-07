"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { GENUARY } from "@/lib/genuary";

export function GenuaryBanner() {
    const pathname = usePathname();
    const [dismissed, setDismissed] = useState(false);

    useEffect(() => {
        try {
            if (window.localStorage.getItem(GENUARY.bannerDismissKey) === "1") {
                setDismissed(true);
            }
        } catch {
            // Storage unavailable (private mode or blocked).
        }
    }, []);

    if (pathname !== "/" || dismissed) return null;

    function dismiss() {
        setDismissed(true);
        try {
            window.localStorage.setItem(GENUARY.bannerDismissKey, "1");
        } catch {
            // Storage unavailable.
        }
    }

    return (
        <aside
            aria-label={GENUARY.banner.label}
            className="border-b border-alea-600/30 bg-alea-600/10 text-foreground"
        >
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 text-xs leading-relaxed sm:text-sm">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="rounded bg-alea-100 px-1.5 py-0.5 text-xs font-semibold text-alea-800 dark:bg-alea-900 dark:text-alea-100">
                        {GENUARY.banner.label}
                    </span>
                    <span>{GENUARY.banner.text}</span>
                    <Link
                        href={GENUARY.route}
                        className="font-medium underline underline-offset-4 hover:text-alea-700 dark:hover:text-alea-300"
                    >
                        {GENUARY.banner.cta}
                    </Link>
                </div>
                <button
                    type="button"
                    onClick={dismiss}
                    aria-label={GENUARY.banner.dismissLabel}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                    <X className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>
        </aside>
    );
}
