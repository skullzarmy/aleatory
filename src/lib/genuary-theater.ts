/** The running order of `/genuary/theater`, free of React so it is testable. */

export interface TheaterEntry {
    readonly address: string;
    readonly name: string;
    /** Display names, in credit order. */
    readonly artists: readonly string[];
    readonly day: number;
    readonly theme: string | null;
    readonly coverUrl: string | null;
}

/**
 * The entry after `current`. In order it walks the list and wraps. Shuffled it
 * draws from the ones `seen` has not had yet, and starts a new round once every
 * entry has been on. One that failed to run sits out while anything else can.
 * Null when nothing can go on.
 */
export function nextEntry(
    entries: readonly TheaterEntry[],
    state: {
        readonly current: string | null;
        readonly shuffle: boolean;
        readonly seen: ReadonlySet<string>;
        readonly failed: ReadonlySet<string>;
    },
    random: () => number = Math.random,
): TheaterEntry | null {
    const able = entries.filter((e) => !state.failed.has(e.address));
    if (able.length === 0) return null;
    const others = able.filter((e) => e.address !== state.current);
    if (others.length === 0) return able[0];

    if (state.shuffle) {
        const unseen = others.filter((e) => !state.seen.has(e.address));
        const pool = unseen.length > 0 ? unseen : others;
        return pool[Math.floor(random() * pool.length)];
    }

    const at = entries.findIndex((e) => e.address === state.current);
    const ahead = [...entries.slice(at + 1), ...entries.slice(0, at + 1)];
    return ahead.find((e) => !state.failed.has(e.address)) ?? null;
}
