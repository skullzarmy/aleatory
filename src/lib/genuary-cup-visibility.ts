import { GENUARY, getGenuaryClockState, UTC_MONTHS } from "./genuary";
import { cupAnnounceDateIso } from "./genuary-cup-core.mjs";
import { eventWindowEndIso, normalizeWindowStartIso } from "./genuary-draw-core.mjs";
import { getGenuaryNow, getGenuaryRehearsalInfo, getGenuaryWindowStartIso } from "./genuary-store";

export function isCupVisible(): boolean {
    return GENUARY.showCup || getGenuaryRehearsalInfo().active;
}

/** The Cup is on show and its window is open, so a mint made now can count. */
export function isCupOpen(): boolean {
    const clock = getGenuaryClockState(getGenuaryNow().getTime(), getGenuaryWindowStartIso());
    return isCupVisible() && clock.phase === "live";
}

/** Where the Cup stands against the clock. */
export interface CupRace {
    readonly live: boolean;
    /** How long there is to win it, or null once it is over. */
    readonly note: string | null;
}

export function cupRace(nowMs: number, windowStartIso: string): CupRace {
    const { startDate, windowEndIso } = getCupWindowDates(windowStartIso);
    const clock = getGenuaryClockState(nowMs, windowStartIso);
    if (clock.phase === "before") return { live: false, note: `Starts ${startDate.split(",")[0]}` };
    if (clock.phase === "after") return { live: false, note: null };
    // Days turn at 00:00 UTC, so the last one is the day that says so.
    const days = Math.ceil((Date.parse(windowEndIso) - nowMs) / 86_400_000);
    return { live: true, note: days <= 1 ? "Ends today!" : `${days} days left` };
}

/** True when nobody is on the board because it could not be read, and not because nobody is. */
export function isCupUnread({
    data,
    degraded,
}: {
    readonly data: { readonly standings: readonly unknown[] };
    readonly degraded: boolean;
}): boolean {
    return degraded && data.standings.length === 0;
}

/** A Genuary entry while its mints count, for the lines beside a Mint button. */
export interface OpenEntry {
    readonly day: number;
    /** Its day is today, so collecting it now earns the gold stamp. */
    readonly gold: boolean;
}

export function openEntry(day: number | undefined): OpenEntry | null {
    if (day === undefined || !isCupOpen()) return null;
    const clock = getGenuaryClockState(getGenuaryNow().getTime(), getGenuaryWindowStartIso());
    return { day, gold: clock.phase === "live" && clock.day === day };
}

export function isRulesVisible(): boolean {
    return GENUARY.showRules || getGenuaryRehearsalInfo().active;
}

/** The month is over, so every wallet's Wrapped can be read. A rehearsal waits for its own end. */
export function isWrappedOpen(): boolean {
    const clock = getGenuaryClockState(getGenuaryNow().getTime(), getGenuaryWindowStartIso());
    return clock.phase === "after";
}

/** Formats an ISO timestamp as a plain UTC date like `January 1, 2027`. */
export function formatUtcLongDate(iso: string): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    const d = new Date(ms);
    return `${UTC_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** Formats an ISO timestamp to the minute, like `January 9, 2027, 00:10 UTC`. */
export function formatUtcMinute(iso: string): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    return `${formatUtcLongDate(iso)}, ${new Date(ms).toISOString().slice(11, 16)} UTC`;
}

/** Returns key human-readable UTC dates for the Collector's Cup window. */
export function getCupWindowDates(windowStartIso: string): {
    readonly startDate: string;
    readonly lastDayDate: string;
    /** The date the event is over, at 00:00 UTC. */
    readonly windowEndDate: string;
    /** The same date without its year, as `February 1`. */
    readonly windowEndDay: string;
    readonly publishDate: string;
    readonly windowStartIso: string;
    readonly windowEndIso: string;
    readonly publishIso: string;
} {
    const normStart = normalizeWindowStartIso(windowStartIso);
    const normEnd = eventWindowEndIso(normStart);
    const lastDayIso = new Date(Date.parse(normEnd) - 86_400_000).toISOString();
    const publishIso = cupAnnounceDateIso(normStart);
    return {
        startDate: formatUtcLongDate(normStart),
        lastDayDate: formatUtcLongDate(lastDayIso),
        windowEndDate: formatUtcLongDate(normEnd),
        windowEndDay: formatUtcLongDate(normEnd).split(",")[0],
        publishDate: formatUtcLongDate(publishIso),
        windowStartIso: normStart,
        windowEndIso: normEnd,
        publishIso,
    };
}
