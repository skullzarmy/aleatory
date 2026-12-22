"use client";

import { useEffect, useState } from "react";
import { GENUARY, getGenuaryClockState, type GenuaryClockState } from "@/lib/genuary";

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Renders the static UTC start date on SSR and switches to a live countdown
 * (or active January day) after mount so hydration stays clean.
 */
export function GenuaryCountdown({
    onClockChange,
    windowStartIso = GENUARY.startsAtIso,
    clockOffsetMs = 0,
}: {
    onClockChange?: (state: GenuaryClockState) => void;
    windowStartIso?: string;
    clockOffsetMs?: number;
} = {}) {
    const [clock, setClock] = useState<GenuaryClockState | null>(null);

    useEffect(() => {
        const update = () => {
            const next = getGenuaryClockState(Date.now() + clockOffsetMs, windowStartIso);
            setClock(next);
            onClockChange?.(next);
        };
        // Tick every second in the final hour so the seconds count down; every
        // 15 seconds before that.
        let timer = 0;
        const tick = () => {
            update();
            const ms = Date.now() + clockOffsetMs;
            const startMs = Date.parse(windowStartIso);
            const finalHour =
                Number.isFinite(startMs) && startMs - ms > 0 && startMs - ms <= 3_600_000;
            timer = window.setTimeout(tick, finalHour ? 1_000 : 15_000);
        };
        tick();
        return () => window.clearTimeout(timer);
    }, [onClockChange, windowStartIso, clockOffsetMs]);

    if (clock === null) {
        return (
            <div className="inline-flex min-h-[48px] flex-wrap items-center gap-2 rounded-lg border border-border bg-background/85 px-4 py-2.5 font-mono text-xs text-foreground backdrop-blur-sm sm:text-sm">
                <span className="h-2 w-2 rounded-full bg-genuary" aria-hidden="true" />
                <span>{GENUARY.hero.startLabel}</span>
            </div>
        );
    }

    if (clock.phase === "live") {
        return (
            <div className="inline-flex min-h-[48px] items-center gap-2.5 rounded-lg border border-genuary bg-genuary-soft px-4 py-2.5 font-mono text-xs font-semibold text-genuary-soft-foreground sm:text-sm">
                <span className="h-2 w-2 rounded-full bg-genuary" aria-hidden="true" />
                <span>
                    {GENUARY.countdown.livePrefix} · Day {clock.day}
                </span>
            </div>
        );
    }

    if (clock.phase === "after") {
        return (
            <div className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-border bg-background/85 px-4 py-2.5 font-mono text-xs text-muted-foreground sm:text-sm">
                <span>{GENUARY.countdown.endedLabel}</span>
            </div>
        );
    }

    // In the final hour, minutes and seconds replace days and hours.
    const finalHour = clock.days === 0 && clock.hours === 0;
    const units = finalHour
        ? [
              { value: pad2(clock.minutes), label: "min" },
              { value: pad2(clock.seconds), label: "sec" },
          ]
        : [
              { value: String(clock.days), label: clock.days === 1 ? "day" : "days" },
              { value: pad2(clock.hours), label: "hrs" },
              { value: pad2(clock.minutes), label: "min" },
          ];

    return (
        <div
            className="inline-flex min-h-[48px] flex-wrap items-center gap-3 rounded-lg border border-border bg-background/85 px-4 py-2.5 backdrop-blur-sm"
            aria-label={
                finalHour
                    ? `${GENUARY.countdown.startsInLabel} ${clock.minutes} ${clock.minutes === 1 ? "minute" : "minutes"}, ${clock.seconds} ${clock.seconds === 1 ? "second" : "seconds"}`
                    : `${GENUARY.countdown.startsInLabel} ${clock.days} ${clock.days === 1 ? "day" : "days"}, ${clock.hours} ${clock.hours === 1 ? "hour" : "hours"}, ${clock.minutes} ${clock.minutes === 1 ? "minute" : "minutes"}`
            }
        >
            <span className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {GENUARY.countdown.startsInLabel}
            </span>
            <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                {units.map((u) => (
                    <span key={u.label} className="inline-flex items-baseline gap-1">
                        <span className="text-lg font-bold text-genuary sm:text-xl">{u.value}</span>
                        <span className="text-xs text-muted-foreground">{u.label}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}
