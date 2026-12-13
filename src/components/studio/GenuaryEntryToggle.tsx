"use client";

import { useEffect, useState } from "react";
import { applyGenuaryPrefill, genuaryPrefillDay, hasGenuaryTag } from "@/lib/genuary";

function utcNowParts(now: Date): { day: number; hhmm: string } {
    const day = genuaryPrefillDay(now);
    const hh = String(now.getUTCHours()).padStart(2, "0");
    const mm = String(now.getUTCMinutes()).padStart(2, "0");
    return { day, hhmm: `${hh}:${mm}` };
}

/**
 * Studio pre-fill checkbox for Genuary 2027. Adds `genuary27` and the clamped
 * optional UTC day tag (`day-01` before Jan 1, `day-31` after Jan 31), or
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
    const [utc, setUtc] = useState<{ day: number; hhmm: string } | null>(null);

    useEffect(() => {
        const update = () => setUtc(utcNowParts(new Date()));
        update();
        const id = window.setInterval(update, 30_000);
        return () => window.clearInterval(id);
    }, []);

    useEffect(() => {
        if (tags.length < 10 && slotError) {
            setSlotError(null);
        }
    }, [tags.length, slotError]);

    function handleToggle(nextChecked: boolean) {
        const result = applyGenuaryPrefill(tags, nextChecked, new Date(), 10, addedDayTag);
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
        setUtcDay(new Date().getUTCDate());
    }, []);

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
