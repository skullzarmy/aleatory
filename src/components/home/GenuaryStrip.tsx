import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GENUARY } from "@/lib/genuary";
import { getGenuaryNow, getGenuaryWindowStartIso } from "@/lib/genuary-store";
import { getGenuaryStrip } from "@/lib/home";

/**
 * Seasonal Genuary vermilion strip rendered above the home hero until the event ends.
 */
export function GenuaryStrip({
    now = getGenuaryNow(),
    showRules = GENUARY.showRules,
}: {
    now?: Date;
    showRules?: boolean;
}) {
    const strip = getGenuaryStrip(now, undefined, undefined, getGenuaryWindowStartIso());
    if (!strip) return null;

    return (
        <aside aria-label="Genuary 2027" className="w-full bg-genuary text-genuary-foreground">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-1.5 text-center text-xs font-medium leading-snug sm:text-sm">
                <Link
                    href={strip.href}
                    className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
                >
                    <span>{strip.text}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Link>
                {showRules && (
                    <span className="inline-flex items-center gap-1 opacity-95">
                        <span aria-hidden="true">·</span>
                        <span>{GENUARY.rules.prefix}</span>
                        <Link
                            href={GENUARY.rules.href}
                            className="underline underline-offset-4 hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
                        >
                            {GENUARY.rules.linkLabel}
                        </Link>
                    </span>
                )}
            </div>
        </aside>
    );
}
