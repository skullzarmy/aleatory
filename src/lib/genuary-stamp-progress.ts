/**
 * How far a stamp card has come, for the pages that only show the number.
 *
 * Kept apart from the card itself, which counts days with the draw's code. That
 * code hashes with Node's crypto, and the tab bar would carry a browser copy of
 * it to every Genuary page.
 */
import type { StampCard } from "./genuary-stamps";

/** Stamps a card needs to be claimed as a collectible once the event is over. */
export const STAMPS_TO_CLAIM = 7;

/** The days a card holds, small enough to send to every Genuary page. */
export interface StampProgress {
    readonly made: readonly number[];
    readonly collected: readonly number[];
}

/** What a mint that just landed did for its collector's card. */
export interface MintedStamp {
    readonly wallet: string;
    /** The day had no Collected stamp before, so this piece is the one on it. */
    readonly earned: boolean;
    readonly progress: StampProgress;
    /** True when the card may be behind, so its count is not worth saying. */
    readonly degraded: boolean;
}

/** A card just read off the chain, with what its wallet made and collected of late. */
export interface CardNews {
    readonly wallet: string;
    /** `day` is the one whose Made stamp the generator is, or null when it earned none. */
    readonly published: readonly {
        readonly generator: string;
        readonly operation: string | null;
        readonly day: number | null;
    }[];
    /** Entries collected from since the record was last read. */
    readonly collected: readonly string[];
    /** The UTC date claiming opens, as `February 1`. */
    readonly opens: string;
    /** The event is running. */
    readonly live: boolean;
    readonly progress: StampProgress;
    /** True when the card may be behind, so its count is not worth saying. */
    readonly degraded: boolean;
}

export function stampProgress(card: StampCard): StampProgress {
    return {
        made: card.days.filter((d) => d.made).map((d) => d.day),
        collected: card.days.filter((d) => d.collected).map((d) => d.day),
    };
}

/** Every stamp on the card, of both kinds. */
export function stampCount({ made, collected }: StampProgress): number {
    return made.length + collected.length;
}

/** Two reads of one card. A card only gains stamps, so between them they have it all. */
export function mergeProgress(a: StampProgress, b: StampProgress): StampProgress {
    const both = (x: readonly number[], y: readonly number[]) =>
        [...new Set([...x, ...y])].sort((m, n) => m - n);
    return { made: both(a.made, b.made), collected: both(a.collected, b.collected) };
}

/** The CDN's tag for the pages of one wallet's card. */
export const stampCardTag = (wallet: string) => `genuary-stamps-${wallet}`;
