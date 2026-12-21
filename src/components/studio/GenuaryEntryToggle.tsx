"use client";

import { useEffect, useState } from "react";
import {
    GENUARY,
    applyGenuaryPrefill,
    genuaryPrefillDay,
    hasGenuaryLookalikeTag,
    hasGenuaryTag,
} from "@/lib/genuary";

interface ClientGenuaryClock {
    readonly windowStartIso: string;
    readonly offsetMs: number;
}

const DEFAULT_CLOCK: ClientGenuaryClock = {
    windowStartIso: GENUARY.startsAtIso,
    offsetMs: 0,
};

let clockPromise: Promise<ClientGenuaryClock> | null = null;

function fetchClientClock(): Promise<ClientGenuaryClock> {
    if (!clockPromise) {
        clockPromise = fetch("/api/genuary/clock", { cache: "no-store" })
            .then(async (res) => {
                if (!res.ok) return DEFAULT_CLOCK;
                const body = (await res.json()) as {
                    windowStartIso?: string;
                    nowIso?: string;
                };
                const windowStartIso =
                    typeof body.windowStartIso === "string" && body.windowStartIso
                        ? body.windowStartIso
                        : GENUARY.startsAtIso;
                const serverMs =
                    typeof body.nowIso === "string" ? Date.parse(body.nowIso) : Number.NaN;
                const offsetMs = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
                // Keep production strictly at zero drift unless shifted meaningfully (>60s).
                const normalizedOffset = Math.abs(offsetMs) > 60_000 ? offsetMs : 0;
                return { windowStartIso, offsetMs: normalizedOffset };
            })
            .catch(() => DEFAULT_CLOCK);
    }
    return clockPromise;
}

function utcNowParts(clock: ClientGenuaryClock): { day: number; hhmm: string } {
    const now = new Date(Date.now() + clock.offsetMs);
    const day = genuaryPrefillDay(now, clock.windowStartIso);
    const hh = String(now.getUTCHours()).padStart(2, "0");
    const mm = String(now.getUTCMinutes()).padStart(2, "0");
    return { day, hhmm: `${hh}:${mm}` };
}

/**
 * Studio pre-fill checkbox for Genuary 2027. Adds `genuary27` and the clamped
 * optional UTC day tag (`day-01` before Day 1, `day-31` after Day 31), or
 * `genuary27` alone when only 1 tag slot is free. Unchecking removes both
 * `genuary27` and any day tag this checkbox added.
 */
export function GenuaryEntryToggle({
    tags,
    onChange,
    disabled = false,
}: {
    tags: string[];
    onChange: (tags: string[]) => void;
    disabled?: boolean;
}) {
    const checked = hasGenuaryTag(tags);
    const [slotError, setSlotError] = useState<string | null>(null);
    const [addedDayTag, setAddedDayTag] = useState<string | null>(null);
    const [clock, setClock] = useState<ClientGenuaryClock>(DEFAULT_CLOCK);
    const [utc, setUtc] = useState<{ day: number; hhmm: string } | null>(null);

    useEffect(() => {
        let cancelled = false;
        void fetchClientClock().then((resolved) => {
            if (!cancelled) {
                setClock(resolved);
                setUtc(utcNowParts(resolved));
            }
        });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        const update = () => setUtc(utcNowParts(clock));
        update();
        const id = window.setInterval(update, 30_000);
        return () => window.clearInterval(id);
    }, [clock]);

    useEffect(() => {
        if (tags.length < 10 && slotError) {
            setSlotError(null);
        }
    }, [tags.length, slotError]);

    function handleToggle(nextChecked: boolean) {
        const effectiveNow = new Date(Date.now() + clock.offsetMs);
        const result = applyGenuaryPrefill(
            tags,
            nextChecked,
            effectiveNow,
            10,
            addedDayTag,
            clock.windowStartIso,
        );
        setSlotError(result.error);
        if (!result.error) {
            setAddedDayTag(nextChecked ? result.addedDayTag : null);
            onChange(result.tags);
        }
    }

    return (
        <div className="mt-2 space-y-1.5 rounded-md border border-border/80 bg-muted/35 p-3">
            <label
                className={`flex items-center gap-2 text-xs font-medium text-foreground ${
                    disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer select-none"
                }`}
            >
                <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={(e) => handleToggle(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-genuary"
                />
                <span>This is a Genuary 2027 entry</span>
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">
                Your piece counts for the UTC day you publish it.
                {utc ? ` It's Day ${utc.day} in UTC right now (${utc.hhmm} UTC).` : ""}
            </p>
            {!checked && hasGenuaryLookalikeTag(tags) && (
                <p className="text-xs font-medium text-genuary">
                    {GENUARY.studio.lookalikeToggleHint}
                </p>
            )}
            {slotError && (
                <p role="alert" className="text-xs font-medium text-destructive">
                    {slotError}
                </p>
            )}
        </div>
    );
}

/**
 * Reminder shown in DeployForm and PreflightModal whenever a draft carries `genuary27`.
 */
export function GenuaryEntryReminder({ tags }: { tags: readonly string[] | undefined }) {
    const [utcDay, setUtcDay] = useState<number | null>(null);

    useEffect(() => {
        let cancelled = false;
        void fetchClientClock().then((resolved) => {
            if (!cancelled) {
                setUtcDay(
                    genuaryPrefillDay(
                        new Date(Date.now() + resolved.offsetMs),
                        resolved.windowStartIso,
                    ),
                );
            }
        });
        return () => {
            cancelled = true;
        };
    }, []);

    if (hasGenuaryLookalikeTag(tags)) {
        return (
            <aside className="rounded-lg border border-genuary/40 bg-genuary-soft/60 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
                {GENUARY.studio.lookalikeReminder}
            </aside>
        );
    }

    if (!hasGenuaryTag(tags)) return null;

    return (
        <aside className="rounded-lg border border-genuary/40 bg-genuary-soft/60 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
            <strong className="font-semibold">Genuary entry:</strong>{" "}
            {utcDay !== null
                ? `this piece counts for Day ${utcDay}, the UTC day you publish it.`
                : "this piece counts for the UTC day you publish it."}
        </aside>
    );
}
