"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { GENUARY } from "@/lib/genuary";
import type { StoredPromptTribute } from "@/lib/genuary-themes";
import { GenuaryTributePanel, tributeBothCount } from "./GenuaryTributePanel";

function formatRemaining(targetMs: number, nowMs: number): { hours: number; minutes: number } {
    const diff = Math.max(0, targetMs - nowMs);
    const hours = Math.floor(diff / 3_600_000);
    const minutes = Math.floor((diff % 3_600_000) / 60_000);
    return { hours, minutes };
}

/**
 * Live Today card shown during Jan 1..31 UTC on `/genuary`.
 * Countdown updates visually each minute and announces to screen readers only
 * when the user presses "Announce time until this day closes".
 */
export function GenuaryTodayCard({
    day,
    weekday,
    promptTitle,
    promptCredit,
    promptTribute,
    nextPromptIso,
    initialNowIso,
    entryCount,
}: {
    day: number;
    weekday: string;
    promptTitle: string | null;
    promptCredit?: string;
    promptTribute?: StoredPromptTribute;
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
        const tick = () => setRemaining(formatRemaining(targetMs, Date.now() + offsetMs));
        const id = window.setInterval(tick, 30_000);
        return () => window.clearInterval(id);
    }, [targetMs, initialNowIso]);

    const countdownText = `Day ${day} closes in ${remaining.hours}h ${remaining.minutes}m (UTC)`;

    const headline = (
        <>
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
        </>
    );

    return (
        <section
            aria-labelledby="genuary-today-heading"
            className="mx-auto max-w-7xl px-4 pt-8 sm:pt-10"
        >
            <div className="rounded-2xl border border-genuary/40 bg-card-background p-6 shadow-sm sm:p-8 lg:p-10">
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-genuary">
                    Day {day} · {weekday}, January {day}
                </p>

                {promptTribute ? (
                    <>
                        <div className="mt-4 grid gap-4 lg:grid-cols-2">
                            <div className="rounded-xl border-2 border-border p-5 sm:p-6">
                                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    {GENUARY.tribute.dayThemeLabel}
                                </p>
                                {headline}
                            </div>
                            <GenuaryTributePanel tribute={promptTribute} day={day} variant="hero" />
                        </div>
                        <p className="mt-5 text-base font-semibold text-foreground sm:text-lg">
                            {tributeBothCount(day)}
                        </p>
                    </>
                ) : (
                    headline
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
