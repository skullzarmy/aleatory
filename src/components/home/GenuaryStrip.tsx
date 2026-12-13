import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getGenuaryStrip } from "@/lib/home";

/**
 * Seasonal Genuary vermilion strip rendered above the home hero from Dec 1 through Jan 31 (UTC).
 */
export function GenuaryStrip({ now }: { now?: Date }) {
    const strip = getGenuaryStrip(now);
    if (!strip) return null;

    return (
        <aside aria-label="Genuary 2027" className="w-full bg-genuary text-genuary-foreground">
            <div className="mx-auto flex max-w-7xl items-center justify-center px-4 py-1.5 text-center text-xs font-medium leading-snug sm:text-sm">
                <Link
                    href={strip.href}
                    className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
                >
                    <span>{strip.text}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Link>
            </div>
        </aside>
    );
}
