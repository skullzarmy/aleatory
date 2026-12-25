/**
 * How far a stamp card has come, for the pages that only show the number.
 *
 * Kept apart from the card itself, which counts days with the draw's code. That
 * code hashes with Node's crypto, and the tab bar would carry a browser copy of
 * it to every Genuary page.
 */
import type { StampCard } from "./genuary-stamps";

/** The days a card holds, small enough to send to every Genuary page. */
export interface StampProgress {
    readonly made: readonly number[];
    readonly collected: readonly number[];
}

export function stampProgress(card: StampCard): StampProgress {
    return {
        made: card.days.filter((d) => d.made).map((d) => d.day),
        collected: card.days.filter((d) => d.collected).map((d) => d.day),
    };
}

/** The "12" of "12 of 31", counting `alsoCollected` when it is not on the card yet. */
export function daysStamped(progress: StampProgress, alsoCollected?: number): number {
    const days = new Set([...progress.made, ...progress.collected]);
    if (alsoCollected !== undefined) days.add(alsoCollected);
    return days.size;
}
