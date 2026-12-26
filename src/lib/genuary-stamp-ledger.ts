/**
 * The saved half of the stamp cards: who collected from which entry first, read
 * off the chain once and kept in the event store.
 *
 * One hash per wallet, one field per generator, holding that wallet's first
 * collect from it. A second hash records the block each generator has been read
 * up to. What a collect means (its day, gold, whose piece it was, whether the
 * entry still stands) is decided when a card is drawn, so a blocklist or tag
 * change needs no rewrite here.
 *
 * The chain stays the truth. Every write is "set if missing" in block order, so
 * reading a stretch twice, or from two instances at once, lands on the same
 * record, and a generator's mark moves only after its rows are saved. Raising
 * `VERSION` rebuilds everything from the first block of the event.
 */
import { CHUNK_SIZE, fetchGenuaryEntries } from "./genuary-chain";
import {
    FINALITY,
    fetchFinalizedLevel,
    fetchPaginatedEvents,
    fetchTransactionsByIds,
    type TzktEventRow,
} from "./genuary-cup-chain";
import { eventWindowEndIso } from "./genuary-draw-core.mjs";
import { chunks, pool } from "./genuary-entry-read.mjs";
import {
    claimTurn,
    getGenuaryStorePrefix,
    getGenuaryWindowStartIso,
    hashExists,
    hgetAll,
    hsetFields,
    hsetMissing,
    StoreUnavailableError,
} from "./genuary-store";
import { lineage } from "./router";

/** A wallet's first collect from one generator. */
export interface Collect {
    readonly tokenId: string;
    /** The operation that minted the piece, which is its seed. */
    readonly seed: string;
    readonly at: string;
}

export interface CollectRow extends Collect {
    readonly wallet: string;
    readonly generator: string;
}

const VERSION = 2;
/**
 * Blocks before a mark that each read covers again, about 15 minutes. TzKT
 * answers from several servers, and one that is behind can miss a block another
 * has already called final.
 */
const OVERLAP = 150;
const REFRESH_SECONDS = 120;
/** How long a mint noted ahead of the record is kept, which is long past the record catching up. */
const NOTED_SECONDS = 3_600;

function keyOf(windowStartIso: string, rest: string): string {
    return `${getGenuaryStorePrefix()}stamps:v${VERSION}:${windowStartIso.slice(0, 10)}:${rest}`;
}

export async function walletCollects(
    wallet: string,
    windowStartIso: string = getGenuaryWindowStartIso(),
): Promise<Record<string, Collect>> {
    const saved = await hgetAll(keyOf(windowStartIso, wallet));
    return saved as Record<string, Collect>;
}

/**
 * Notes a mint its collector is looking at now, so the card holds its stamp
 * before the block is final. It sits beside the record and never in it: the
 * record wins as soon as it has read that block, and a claim reads only that.
 */
export async function noteCollect(
    { wallet, generator, tokenId, seed, at }: CollectRow,
    windowStartIso: string = getGenuaryWindowStartIso(),
): Promise<void> {
    await hsetMissing(
        [
            {
                key: keyOf(windowStartIso, `noted:${wallet}`),
                field: generator,
                value: { tokenId, seed, at } satisfies Collect,
            },
        ],
        NOTED_SECONDS,
    );
}

/** The record, with what was minted since it was last read. */
export async function latestCollects(
    wallet: string,
    windowStartIso: string = getGenuaryWindowStartIso(),
): Promise<Record<string, Collect>> {
    const [noted, saved] = await Promise.all([
        hgetAll(keyOf(windowStartIso, `noted:${wallet}`)),
        walletCollects(wallet, windowStartIso),
    ]);
    return { ...(noted as Record<string, Collect>), ...saved };
}

export interface LedgerSource {
    /** Every generator whose collects the cards may need. */
    generators(): Promise<string[]>;
    /** The newest block no reorganization can replace. */
    finalizedLevel(): Promise<number>;
    /** Collects from `generators` after `afterLevel` (null for all) up to `toLevel`, oldest first. */
    collects(
        generators: readonly string[],
        afterLevel: number | null,
        toLevel: number,
    ): Promise<CollectRow[]>;
}

/**
 * Brings the record up to the newest final block. Generators at the same mark
 * are read together, and one that is new to the event starts from its first
 * day. The end of the last stretch is read again, for a block that came late. Any failed read throws before that group's mark moves, so the next turn
 * reads the same stretch again.
 */
export async function foldCollects(
    source: LedgerSource = chainSource,
    windowStartIso: string = getGenuaryWindowStartIso(),
): Promise<void> {
    const marksKey = keyOf(windowStartIso, "read-to");
    const [generators, toLevel, marks] = await Promise.all([
        source.generators(),
        source.finalizedLevel(),
        hgetAll(marksKey),
    ]);

    const groups = new Map<number | null, string[]>();
    for (const generator of generators) {
        const mark = marks[generator];
        const after = typeof mark === "number" ? mark : null;
        if (after !== null && after >= toLevel) continue;
        groups.set(after, [...(groups.get(after) ?? []), generator]);
    }

    for (const [after, group] of groups) {
        for (const chunk of chunks(group, CHUNK_SIZE)) {
            const from = after === null ? null : after - OVERLAP;
            const rows = await source.collects(chunk, from, toLevel);
            const first = new Map<string, CollectRow>();
            for (const row of rows) {
                const id = `${row.wallet}:${row.generator}`;
                if (!first.has(id)) first.set(id, row);
            }
            await hsetMissing(
                [...first.values()].map(({ wallet, generator, tokenId, seed, at }) => ({
                    key: keyOf(windowStartIso, wallet),
                    field: generator,
                    value: { tokenId, seed, at } satisfies Collect,
                })),
            );
            await hsetFields(marksKey, Object.fromEntries(chunk.map((g) => [g, toLevel])));
        }
    }
}

/** Whether the record has read any generator yet. */
export async function recordStarted(
    windowStartIso: string = getGenuaryWindowStartIso(),
): Promise<boolean> {
    return hashExists(keyOf(windowStartIso, "read-to"));
}

/** The block every one of `generators` has been read up to, or null when one has not been read. */
export async function recordedThrough(
    generators: readonly string[],
    windowStartIso: string = getGenuaryWindowStartIso(),
): Promise<number | null> {
    const marks = await hgetAll(keyOf(windowStartIso, "read-to"));
    let lowest = Number.POSITIVE_INFINITY;
    for (const generator of generators) {
        const mark = marks[generator];
        if (typeof mark !== "number") return null;
        lowest = Math.min(lowest, mark);
    }
    return lowest;
}

let askedAt = 0;

/**
 * Whether this caller should fold now. One does in every two minutes, whatever
 * the traffic, and an instance that just asked does not ask the store again.
 */
export async function foldIsDue(): Promise<boolean> {
    const now = Date.now();
    if (now - askedAt < (REFRESH_SECONDS * 1000) / 2) return false;
    askedAt = now;
    return claimTurn(keyOf(getGenuaryWindowStartIso(), "turn"), REFRESH_SECONDS);
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

const chainSource: LedgerSource = {
    async generators() {
        return (await fetchGenuaryEntries()).entries.map((e) => e.address);
    },

    finalizedLevel: fetchFinalizedLevel,

    collects: (generators, afterLevel, toLevel) =>
        readCollects({ generators }, afterLevel, toLevel),
};

/** Collects from `generators` by anybody, or everything one `buyer` collected. */
async function readCollects(
    of: { readonly generators: readonly string[] } | { readonly buyer: string },
    afterLevel: number | null,
    toLevel: number,
): Promise<CollectRow[]> {
    const windowStartIso = getGenuaryWindowStartIso();
    const windowEndIso = eventWindowEndIso(windowStartIso);
    const markets = (await lineage()).marketplaces.map((m) => m.address);
    if (markets.length === 0) throw new StoreUnavailableError("No marketplace is known");

    const after = afterLevel === null ? "" : `&level.gt=${afterLevel}`;
    const range = `timestamp.ge=${encodeURIComponent(windowStartIso)}&timestamp.lt=${encodeURIComponent(windowEndIso)}${after}&level.le=${toLevel}`;
    const wanted = "buyer" in of ? null : new Set(of.generators);
    const bought = "buyer" in of ? `&payload.buyer=${of.buyer}` : "";
    const minted = "buyer" in of ? "" : `contract.in=${of.generators.join(",")}&`;
    const [mints, allSales] = await Promise.all([
        fetchPaginatedEvents(`${minted}tag=mint${bought}&${range}`),
        fetchPaginatedEvents(`contract.in=${markets.join(",")}&tag=sale${bought}&${range}`),
    ]);
    const sales = allSales.filter(
        (ev) =>
            (wanted?.has(text(ev.payload?.collection)) ?? true) &&
            ev.payload?.buyer !== ev.payload?.seller,
    );

    // A piece bought now may have been minted in a stretch read long ago, or by somebody else.
    const soldFrom = [...new Set(sales.map((ev) => text(ev.payload?.collection)))];
    const allMints =
        soldFrom.length > 0 && (afterLevel !== null || wanted === null)
            ? await pool(chunks(soldFrom, CHUNK_SIZE), (part) =>
                  fetchPaginatedEvents(
                      `contract.in=${part.join(",")}&tag=mint&level.le=${toLevel}`,
                  ),
              )
            : [];
    const mintTx = new Map<string, number>();
    for (const ev of [...mints, ...allMints.flat()]) {
        if (ev.transactionId === undefined) continue;
        mintTx.set(`${ev.contract?.address}:${ev.payload?.token_id}`, ev.transactionId);
    }

    const found = [
        ...mints.map((ev) => ({ ev, generator: text(ev.contract?.address) })),
        ...sales.map((ev) => ({ ev, generator: text(ev.payload?.collection) })),
    ].sort((a, b) => a.ev.level - b.ev.level || a.ev.id - b.ev.id);
    const txOf = ({ ev, generator }: { ev: TzktEventRow; generator: string }) =>
        mintTx.get(`${generator}:${ev.payload?.token_id}`);
    const transactions = await fetchTransactionsByIds(found.flatMap((f) => txOf(f) ?? []));

    return found.flatMap((f) => {
        const wallet = text(f.ev.payload?.buyer);
        const seed = transactions.get(txOf(f) ?? -1)?.hash;
        if (!wallet || wallet.startsWith("KT1") || !seed) return [];
        return [
            {
                wallet,
                generator: f.generator,
                tokenId: String(f.ev.payload?.token_id ?? ""),
                seed,
                at: f.ev.timestamp,
            },
        ];
    });
}

/**
 * What `wallet` collected since the record was last read, up to the chain's
 * head. The rows are for `noteCollect`, once their generators are known entries.
 */
export async function newestCollects(wallet: string): Promise<CollectRow[]> {
    const [marks, finalized] = await Promise.all([
        hgetAll(keyOf(getGenuaryWindowStartIso(), "read-to")),
        fetchFinalizedLevel(),
    ]);
    const read = Object.values(marks).filter((m): m is number => typeof m === "number");
    const after = read.length > 0 ? Math.min(...read) - OVERLAP : null;
    return readCollects({ buyer: wallet }, after, finalized + FINALITY);
}
