import { GENUARY } from "./genuary";
import { cupAnnounceDateIso } from "./genuary-cup-core.mjs";
import { eventWindowEndIso, normalizeWindowStartIso } from "./genuary-draw-core.mjs";
import { getGenuaryRehearsalInfo } from "./genuary-store";

const MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
] as const;

export function isCupVisible(): boolean {
    return GENUARY.showCup || getGenuaryRehearsalInfo().active;
}

export function isRulesVisible(): boolean {
    return GENUARY.showRules || getGenuaryRehearsalInfo().active;
}

/** Formats an ISO timestamp as a plain UTC date like `January 1, 2027`. */
export function formatUtcLongDate(iso: string): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    const d = new Date(ms);
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** Returns key human-readable UTC dates for the Collector's Cup window. */
export function getCupWindowDates(windowStartIso: string): {
    readonly startDate: string;
    readonly lastDayDate: string;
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
        publishDate: formatUtcLongDate(publishIso),
        windowStartIso: normStart,
        windowEndIso: normEnd,
        publishIso,
    };
}
