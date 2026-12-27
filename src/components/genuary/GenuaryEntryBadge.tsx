"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GENUARY, GENUARY_YEAR } from "@/lib/genuary";

function fill(template: string, day: number): string {
    return template.replace("{day}", String(day)).replace("{year}", String(GENUARY_YEAR));
}

/** Vermilion pill naming a Genuary entry's day: "Genuary · Day 4". */
export function GenuaryDayBadge({
    day,
    variant = "inline",
}: {
    day: number;
    /** `overlay` sits on a card's image; `inline` sits in a page header. */
    variant?: "overlay" | "inline";
}) {
    return (
        <span
            className={`inline-flex items-center border border-genuary/60 bg-genuary-soft font-mono font-semibold uppercase text-genuary-soft-foreground ${
                variant === "overlay"
                    ? "rounded-md px-2 py-0.5 text-[10px] leading-tight tracking-wide shadow-sm"
                    : "rounded-full px-3 py-1 text-xs tracking-wider"
            }`}
        >
            <span aria-hidden>{fill(GENUARY.entryBadge.label, day)}</span>
            <span className="sr-only">{fill(GENUARY.entryBadge.srLabel, day)}</span>
        </span>
    );
}

/**
 * The badge, plus one line saying collecting from it counts toward the
 * Collector's Cup while it does, for generator and piece page headers.
 */
export function GenuaryEntryNote({ day, cupOpen }: { day: number; cupOpen: boolean }) {
    return (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Link href={GENUARY.route} className="rounded-full">
                <GenuaryDayBadge day={day} />
            </Link>
            {cupOpen && (
                <p className="text-xs text-muted-foreground">
                    {GENUARY.entryBadge.cupLine}{" "}
                    <Link
                        href={`${GENUARY.route}/cup`}
                        className="underline underline-offset-2 hover:text-foreground"
                    >
                        {GENUARY.entryBadge.cupLinkLabel}
                    </Link>
                </p>
            )}
        </div>
    );
}

let daysPromise: Promise<ReadonlyMap<string, number>> | null = null;

function fetchEntryDays(): Promise<ReadonlyMap<string, number>> {
    if (!daysPromise) {
        daysPromise = fetch("/api/genuary/entries")
            .then(async (res) => {
                if (!res.ok) return new Map<string, number>();
                const body = (await res.json()) as { days?: Record<string, unknown> };
                const out = new Map<string, number>();
                for (const [address, day] of Object.entries(body.days ?? {})) {
                    if (typeof day === "number" && Number.isInteger(day)) out.set(address, day);
                }
                return out;
            })
            .catch(() => {
                daysPromise = null;
                return new Map<string, number>();
            });
    }
    return daysPromise;
}

/**
 * Card overlay for client feeds: shows the day badge when the generator is a
 * Genuary entry. One request per page load serves every card on it.
 */
export function GenuaryCardBadge({ generator }: { generator: string }) {
    const [day, setDay] = useState<number | null>(null);
    useEffect(() => {
        let live = true;
        void fetchEntryDays().then((days) => {
            if (live) setDay(days.get(generator) ?? null);
        });
        return () => {
            live = false;
        };
    }, [generator]);
    if (day === null) return null;
    return (
        <span className="absolute bottom-2 left-2 z-10">
            <GenuaryDayBadge day={day} variant="overlay" />
        </span>
    );
}
