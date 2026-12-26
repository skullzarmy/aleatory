"use client";

import { useEffect, useState } from "react";
import {
    GENUARY,
    applyGenuaryPrefill,
    genuaryPublishNotes,
    getGenuaryClockState,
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

/** The event's clock, null until the server has said what it is. */
function useGenuaryClock(): (ClientGenuaryClock & { readonly nowMs: number }) | null {
    const [clock, setClock] = useState<ClientGenuaryClock | null>(null);
    const [nowMs, setNowMs] = useState(0);

    useEffect(() => {
        let cancelled = false;
        let timer = 0;
        void fetchClientClock().then((resolved) => {
            if (cancelled) return;
            const tick = () => setNowMs(Date.now() + resolved.offsetMs);
            tick();
            setClock(resolved);
            timer = window.setInterval(tick, 30_000);
        });
        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, []);

    return clock && { ...clock, nowMs };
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
    const clock = useGenuaryClock();

    useEffect(() => {
        if (tags.length < 10 && slotError) {
            setSlotError(null);
        }
    }, [tags.length, slotError]);

    function handleToggle(nextChecked: boolean) {
        const { offsetMs, windowStartIso } = clock ?? DEFAULT_CLOCK;
        const effectiveNow = new Date(Date.now() + offsetMs);
        const result = applyGenuaryPrefill(
            tags,
            nextChecked,
            effectiveNow,
            10,
            addedDayTag,
            windowStartIso,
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
            <p className="min-h-5 text-xs leading-relaxed text-muted-foreground">
                {clock && genuaryPublishNotes(clock.nowMs, clock.windowStartIso).checkbox}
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
 * Reminder shown in DeployForm and PreflightModal whenever a draft's tags mention Genuary.
 */
export function GenuaryEntryReminder({ tags }: { tags: readonly string[] | undefined }) {
    const clock = useGenuaryClock();
    const lookalike = hasGenuaryLookalikeTag(tags);
    if (!clock || !(lookalike || hasGenuaryTag(tags))) return null;

    const { phase } = getGenuaryClockState(clock.nowMs, clock.windowStartIso);
    return (
        <aside className="rounded-lg border border-genuary/40 bg-genuary-soft/60 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
            {lookalike && phase === "live"
                ? GENUARY.studio.lookalikeReminder
                : genuaryPublishNotes(clock.nowMs, clock.windowStartIso).publishCheck}
        </aside>
    );
}
