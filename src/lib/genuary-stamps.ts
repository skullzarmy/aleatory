/**
 * The Genuary stamp card: one per wallet, 31 days, two stamps a day.
 *
 * Made: the wallet entered that day. Collected: the wallet minted, bought or
 * won an offer on a piece another artist made for that day, at any time in the
 * event, and the stamp is gold when that happened on the day itself. Each stamp
 * carries the seed of what earned it, which decides its drawing.
 */
import { GENUARY_DAYS } from "./genuary";
import { genuaryEntryDayCore } from "./genuary-draw-core.mjs";
import type { Collect } from "./genuary-stamp-ledger";

/** Stamps a card needs to be claimed as a collectible once the event is over. */
export const STAMPS_TO_CLAIM = 7;

export interface StampEntry {
    readonly address: string;
    readonly name: string;
    readonly day: number;
    readonly sealedAt: string;
    readonly creators: readonly string[];
}

export interface MadeStamp {
    readonly seed: string;
    /** Null for a day in the draw without a published generator. */
    readonly generator: string | null;
    readonly name: string | null;
}

export interface CollectedStamp {
    readonly seed: string;
    readonly generator: string;
    readonly tokenId: string;
    readonly name: string;
    readonly gold: boolean;
}

export interface StampDay {
    readonly day: number;
    /** How many entries by other artists the day has to pick from. */
    readonly entryCount: number;
    readonly made: MadeStamp | null;
    readonly collected: CollectedStamp | null;
}

export interface StampCard {
    readonly wallet: string;
    readonly days: readonly StampDay[];
    readonly madeCount: number;
    readonly collectedCount: number;
    readonly goldCount: number;
    /** Days holding at least one stamp, the "12" of "12 of 31". */
    readonly stampedDays: number;
}

export function stampCard(input: {
    readonly wallet: string;
    readonly windowStartIso: string;
    readonly entries: readonly StampEntry[];
    /** Days this wallet is in the draw without a published generator. */
    readonly emailedDays: readonly number[];
    /** The wallet's first collect from each generator. */
    readonly collects: Readonly<Record<string, Collect>>;
}): StampCard {
    const { wallet } = input;
    const entryCounts = new Map<number, number>();
    const made = new Map<number, MadeStamp>();
    const collected = new Map<number, { stamp: CollectedStamp; atMs: number }>();

    const bySealing = [...input.entries].sort((a, b) => a.sealedAt.localeCompare(b.sealedAt));
    for (const entry of bySealing) {
        const { day, address } = entry;
        if (entry.creators.includes(wallet)) {
            // A generator has no draw of its own. Its address is the seed its
            // own page opens on, and is as fixed as the contract.
            if (!made.has(day)) {
                made.set(day, { seed: address, generator: address, name: entry.name });
            }
            continue;
        }
        entryCounts.set(day, (entryCounts.get(day) ?? 0) + 1);
        const collect = input.collects[address];
        if (!collect) continue;
        // The first collect keeps the stamp. One on the day itself comes before
        // every later one, so gold never waits behind plain.
        const atMs = Date.parse(collect.at);
        const held = collected.get(day);
        if (held && held.atMs <= atMs) continue;
        collected.set(day, {
            atMs,
            stamp: {
                seed: collect.seed,
                generator: address,
                tokenId: collect.tokenId,
                name: `${entry.name} #${Number(collect.tokenId) + 1}`,
                gold: genuaryEntryDayCore(collect.at, input.windowStartIso) === day,
            },
        });
    }
    for (const day of input.emailedDays) {
        if (!made.has(day)) {
            made.set(day, { seed: `${wallet}:${day}`, generator: null, name: null });
        }
    }

    return {
        wallet,
        days: Array.from({ length: GENUARY_DAYS }, (_, i) => ({
            day: i + 1,
            entryCount: entryCounts.get(i + 1) ?? 0,
            made: made.get(i + 1) ?? null,
            collected: collected.get(i + 1)?.stamp ?? null,
        })),
        madeCount: made.size,
        collectedCount: collected.size,
        goldCount: [...collected.values()].filter((c) => c.stamp.gold).length,
        stampedDays: new Set([...made.keys(), ...collected.keys()]).size,
    };
}

/** One stamp as it is drawn, whichever kind it is. */
export interface EarnedStamp {
    readonly kind: "made" | "collected";
    readonly day: number;
    readonly seed: string;
    readonly gold: boolean;
}

/** Every stamp on a card, by day, the way the sheet lays them out. */
export function earnedStamps(card: StampCard): EarnedStamp[] {
    return card.days.flatMap(({ day, made, collected }) => [
        ...(collected
            ? [{ kind: "collected" as const, day, seed: collected.seed, gold: collected.gold }]
            : []),
        ...(made ? [{ kind: "made" as const, day, seed: made.seed, gold: false }] : []),
    ]);
}

/** The next stamps a card can earn today, the most pressing first. */
export type StampGoal =
    | { readonly kind: "gold"; readonly day: number; readonly entryCount: number }
    | { readonly kind: "made"; readonly day: number }
    | {
          readonly kind: "fill";
          /** The unfilled past day with the most to pick from. */
          readonly day: number;
          readonly entryCount: number;
          readonly daysOpen: number;
      };

export function stampGoals(card: StampCard, today: number): StampGoal[] {
    const goals: StampGoal[] = [];
    const now = card.days[today - 1];
    if (now && !now.collected) {
        goals.push({ kind: "gold", day: today, entryCount: now.entryCount });
    }
    if (now && !now.made) goals.push({ kind: "made", day: today });

    const open = card.days.filter((d) => d.day < today && !d.collected && d.entryCount > 0);
    if (open.length > 0) {
        const richest = open.reduce((a, b) => (b.entryCount > a.entryCount ? b : a));
        goals.push({
            kind: "fill",
            day: richest.day,
            entryCount: richest.entryCount,
            daysOpen: open.length,
        });
    }
    return goals;
}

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

/** A finished card to show what a month of stamps looks like. No wallet's card. */
export function sampleStampCard(): StampCard {
    const gold = new Set([1, 2, 5, 9, 12, 13, 18, 22, 27, 31]);
    const skipped = new Set([4, 8, 11, 16, 17, 23, 25, 30]);
    const days = Array.from({ length: GENUARY_DAYS }, (_, i): StampDay => {
        const day = i + 1;
        return {
            day,
            entryCount: 0,
            made: skipped.has(day)
                ? null
                : { seed: `sample-made-${day}`, generator: null, name: null },
            collected: {
                seed: `sample-collected-${day}`,
                generator: "",
                tokenId: "0",
                name: "Sample",
                gold: gold.has(day),
            },
        };
    });
    return {
        wallet: "",
        days,
        madeCount: GENUARY_DAYS - skipped.size,
        collectedCount: GENUARY_DAYS,
        goldCount: gold.size,
        stampedDays: GENUARY_DAYS,
    };
}
