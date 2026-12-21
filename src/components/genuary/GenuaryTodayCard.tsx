"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { GENUARY } from "@/lib/genuary";
import { GenuaryInMemoryBadge } from "./GenuaryTribute";

function formatRemaining(
    targetMs: number,
    nowMs: number,
): { hours: number; minutes: number; seconds: number } {
    const diff = Math.max(0, targetMs - nowMs);
    const hours = Math.floor(diff / 3_600_000);
    const minutes = Math.floor((diff % 3_600_000) / 60_000);
    const seconds = Math.floor((diff % 60_000) / 1000);
    return { hours, minutes, seconds };
}

/**
 * Live Today card shown during Jan 1..31 UTC on `/genuary`.
 * Countdown updates visually each minute and announces to screen readers only
 * when the user presses "Announce time until this day closes".
 */
export function GenuaryTodayCard({
    day,
    dateLabel,
    promptTitle,
    promptCredit,
    promptInMemoryOf,
    nextPromptIso,
    initialNowIso,
    entryCount,
}: {
    day: number;
    /** The day's UTC date, like "Friday, January 1", from the event window. */
    dateLabel: string;
    promptTitle: string | null;
    promptCredit?: string;
    promptInMemoryOf?: string;
    nextPromptIso: string;
    initialNowIso: string;
    entryCount: number;
}) {
    const targetMs = Date.parse(nextPromptIso);
    const [remaining, setRemaining] = useState(() =>
        formatRemaining(targetMs, Date.parse(initialNowIso)),
    );
    const [announcement, setAnnouncement] = useState("");

    useEffect(() => {
        const offsetMs = Date.parse(initialNowIso) - Date.now();
        // Every second in the final hour so the seconds count down; every 30 seconds before.
        let id = 0;
        const tick = () => {
            const nowMs = Date.now() + offsetMs;
            setRemaining(formatRemaining(targetMs, nowMs));
            id = window.setTimeout(tick, targetMs - nowMs <= 3_600_000 ? 1_000 : 30_000);
        };
        tick();
        return () => window.clearTimeout(id);
    }, [targetMs, initialNowIso]);

    const countdownText =
        remaining.hours === 0
            ? `Day ${day} closes in ${remaining.minutes}m ${remaining.seconds}s (UTC)`
            : `Day ${day} closes in ${remaining.hours}h ${remaining.minutes}m (UTC)`;

    return (
        <section
            aria-labelledby="genuary-today-heading"
            className="mx-auto max-w-7xl px-4 pt-8 sm:pt-10"
        >
            <div className="rounded-2xl border border-genuary/40 bg-card-background p-6 shadow-sm sm:p-8 lg:p-10">
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-genuary">
                    Day {day} · {dateLabel}
                </p>

                {promptInMemoryOf && (
                    <div className="mt-4">
                        <GenuaryInMemoryBadge name={promptInMemoryOf} />
                    </div>
                )}

                <h1
                    id="genuary-today-heading"
                    className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl lg:text-5xl"
                >
                    {promptTitle ?? `Day ${day}`}
                </h1>

                {promptCredit && (
                    <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                        Theme by {promptCredit}
                    </p>
                )}

                {promptInMemoryOf && (
                    <p className="mt-4 max-w-3xl text-base leading-relaxed text-foreground sm:text-lg">
                        {GENUARY.tribute.explainer}
                    </p>
                )}

                <div className="mt-6 flex flex-wrap items-center gap-3">
                    <Link
                        href="/studio/new"
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-genuary px-5 py-2.5 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90"
                    >
                        <span>Make Day {day} in Studio</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>

                    <a
                        href={`?day=${String(day).padStart(2, "0")}#day-section`}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-border px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                    >
                        <span>
                            See today&apos;s entries{entryCount > 0 ? ` (${entryCount})` : ""}
                        </span>
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </a>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="font-mono">{countdownText}</span>
                    <button
                        type="button"
                        onClick={() => setAnnouncement(countdownText)}
                        className="sr-only focus:not-sr-only focus:rounded focus:border focus:border-border focus:bg-background focus:px-2 focus:py-1 focus:text-foreground"
                    >
                        Announce time until this day closes
                    </button>
                    <span className="sr-only" aria-live="polite">
                        {announcement}
                    </span>
                </div>
            </div>
        </section>
    );
}

/** Closing banner card shown from February 1, 2027 UTC onward. */
export function GenuaryClosingCard() {
    return (
        <section
            aria-labelledby="genuary-closing-heading"
            className="mx-auto max-w-7xl px-4 pt-8 sm:pt-10"
        >
            <div className="rounded-2xl border border-genuary/40 bg-card-background p-6 shadow-sm sm:p-8 lg:p-10">
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-genuary">
                    GENUARY 2027 · COMPLETE
                </p>
                <h1
                    id="genuary-closing-heading"
                    className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
                >
                    Genuary 2027 is complete.
                </h1>
                <p className="mt-2 text-base text-muted-foreground sm:text-lg">
                    Thank you to every artist who made something.
                </p>
            </div>
        </section>
    );
}
