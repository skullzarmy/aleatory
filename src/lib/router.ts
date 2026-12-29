import { CONTRACTS, rpcUrl, tzktApi } from "./config";
import { readStorageHistory } from "./genuary-entry-read.mjs";
import { fetchOrigin, fetchOriginators, indexerFetch, indexerJson } from "./tzkt";
import { cacheWrap } from "./cache";

/**
 * Where everything is, according to the chain. One address in the environment,
 * the router, and the rest read from it, so a redeploy cannot leave a running
 * site pointing at a contract that is gone.
 *
 * Both lists hold every address the router has ever named, newest first. A
 * retired factory's generators are still owned by real artists, and a retired
 * marketplace still holds live listings and escrowed offers.
 *
 * The environment wins where it names something, so a fork can point at its own
 * contracts without deploying a router.
 */
export interface Addresses {
    /** Newest first. The head is where a deploy goes. */
    factories: string[];
    /** Newest first. The router stores only the current one; the rest are history. */
    marketplaces: string[];
    registry: string;
    resolver: string;
}

const EMPTY: Addresses = {
    factories: [],
    marketplaces: [],
    registry: "",
    resolver: "",
};

let cached: { at: number; value: Addresses } | null = null;
const TTL_MS = 60_000;

/**
 * Read the router's storage. The on-chain view carries the same values and
 * needs an RPC round trip per call, and this is on the path of every page.
 * Throws when the router is configured and cannot be read.
 */
async function fromChain(): Promise<Addresses> {
    if (!CONTRACTS.router) return EMPTY;
    const res = await indexerFetch(`${tzktApi()}/v1/contracts/${CONTRACTS.router}/storage`, {
        next: { revalidate: 60 },
    } as RequestInit);
    if (!res.ok || res.status === 204) throw new Error(`router storage: TzKT ${res.status}`);
    const s = (await res.json()) as {
        factories?: string[];
        marketplace?: string;
        registry?: string;
        resolver?: string;
    };
    const current = s.marketplace ?? "";
    const previous = await marketplaceHistory();

    return {
        // `add_factory` conses on, so re-pointing at an earlier factory
        // leaves it in the list twice and every read that fans out over
        // factories queries it twice. Shadownet names one twice today.
        factories: [...new Set(Array.isArray(s.factories) ? s.factories : [])],
        marketplaces: [
            ...new Set([current, ...previous.filter((m) => m !== current)].filter(Boolean)),
        ],
        registry: s.registry ?? "",
        resolver: s.resolver ?? "",
    };
}

/**
 * Every marketplace the router has ever held, newest first.
 *
 * From storage history, which carries each value a field has held however it
 * got there. The first marketplace is written at origination and emits nothing,
 * so an event scan loses it along with every listing and offer on it.
 *
 * A failure here costs the history and not the present.
 */
async function marketplaceHistory(): Promise<string[]> {
    try {
        const res = await indexerFetch(
            `${tzktApi()}/v1/contracts/${CONTRACTS.router}/storage/history?limit=200`,
            { next: { revalidate: 300 } } as RequestInit,
        );
        if (!res.ok) return [];
        const rows = (await res.json()) as { value?: { marketplace?: string } }[];
        const seen: string[] = [];
        for (const row of rows) {
            const address = row?.value?.marketplace;
            if (address && !seen.includes(address)) seen.push(address);
        }
        return seen;
    } catch {
        return [];
    }
}

function withEnv(chain: Addresses): Addresses {
    // An env address goes to the front of its list and does not replace it, or
    // overriding one would hide every generator the others made.
    const envFactory = CONTRACTS.factory;
    return {
        factories: envFactory
            ? [envFactory, ...chain.factories.filter((f) => f !== envFactory)]
            : chain.factories,
        marketplaces: CONTRACTS.marketplace
            ? [
                  CONTRACTS.marketplace,
                  ...chain.marketplaces.filter((m) => m !== CONTRACTS.marketplace),
              ]
            : chain.marketplaces,
        registry: CONTRACTS.registry || chain.registry,
        resolver: CONTRACTS.resolver || chain.resolver,
    };
}

/**
 * The addresses, for a caller that needs to tell an unreadable router from one
 * naming nothing. A failed read is never cached: the last good answer stands in
 * when there is one, and this throws when there is not.
 */
export async function readAddresses(): Promise<Addresses> {
    return cacheWrap("router:addresses", async () => withEnv(await fromChain()), {
        freshMs: 60_000,
        l1Ms: 30_000,
        redisTtlSec: 86_400,
    });
}

/** The addresses, or only what the environment names when the router cannot be read. */
export async function addresses(): Promise<Addresses> {
    return readAddresses().catch(() => withEnv(EMPTY));
}

/** Where a new generator is deployed. */
export async function currentFactory(): Promise<string> {
    return (await addresses()).factories[0] ?? "";
}

/** Every factory, so a reader sees the whole catalog. */
export async function allFactories(): Promise<string[]> {
    return (await addresses()).factories;
}

/** Every factory, for a decision that must not be made against an empty list. */
async function knownFactories(): Promise<string[]> {
    const { factories } = await readAddresses();
    if (factories.length === 0) throw new Error("No factory address is known.");
    return factories;
}

/**
 * A generator's storage, or null when none of the router's factories made the
 * contract, retired ones included. Any contract can carry a generator's storage
 * and name anybody as its artist, so the shape alone vouches for nothing.
 *
 * Throws when the indexer or the router could not be read. That is an outage
 * and says nothing about the generator, which null does.
 */
export async function fetchGeneratorStorage<T>(address: string): Promise<T | null> {
    const [origin, factories] = await Promise.all([fetchOrigin<T>(address), knownFactories()]);
    return origin && factories.includes(origin.creator) ? origin.storage : null;
}

/** Those of `generators` our factories made. Throws when that could not be read. */
export async function madeByFactories(generators: string[]): Promise<Set<string>> {
    if (generators.length === 0) return new Set();
    const [creators, factories] = await Promise.all([
        fetchOriginators(generators),
        knownFactories(),
    ]);
    return new Set([...creators].filter(([, by]) => factories.includes(by)).map(([a]) => a));
}

/**
 * Whether a contract that did not read as a generator is one still on its way:
 * our factories made it a moment ago, or the chain has it and the indexer has
 * yet to.
 */
export async function isSettling(address: string): Promise<boolean> {
    if (!address.startsWith("KT1")) return false;
    const by = (await fetchOriginators([address])).get(address);
    if (by) return (await knownFactories()).includes(by);
    const res = await fetch(
        `${rpcUrl()}/chains/main/blocks/head/context/contracts/${address}/balance`,
        { cache: "no-store" },
    );
    return res.ok;
}

/** Where a new listing or offer goes. */
export async function currentMarketplace(): Promise<string> {
    return (await addresses()).marketplaces[0] ?? "";
}

/** One contract, and when the router adopted it. */
export interface Held {
    address: string;
    /** Still the one in use. */
    current: boolean;
    /** When the router adopted it. Null for the ones it was originated with. */
    since: string | null;
    /** The operation that adopted it, for anyone checking. Null at origination. */
    op: string | null;
}

export interface Lineage {
    /** The one address in the environment. Everything else is read from it. */
    router: string;
    factories: Held[];
    marketplaces: Held[];
    registries: Held[];
    resolvers: Held[];
    /** True when the history was longer than we read, so the oldest are missing. */
    truncated: boolean;
}

interface HistoryRow {
    timestamp?: string;
    operation?: { hash?: string };
    value?: {
        factories?: string[];
        marketplace?: string;
        registry?: string;
        resolver?: string;
    };
}

/** Past this many administrative operations the page says the tail is missing. */
const MOST_HISTORY = 1_000;

/**
 * Every contract this router has pointed at, current and retired, from storage
 * history, which carries each value a field has held and the operation that put
 * it there. Events would miss everything set at origination, which is the first
 * of all four.
 */
export async function lineage(): Promise<Lineage> {
    const router = CONTRACTS.router;
    const empty: Lineage = {
        router,
        factories: [],
        marketplaces: [],
        registries: [],
        resolvers: [],
        truncated: false,
    };
    if (!router) return empty;

    const rows = await readStorageHistory<HistoryRow>(indexerJson, router, MOST_HISTORY).catch(
        () => null,
    );
    return rows ? finish(rows, router, rows.length >= MOST_HISTORY) : empty;
}

/**
 * Turn newest-first storage snapshots into an adoption order. Walked oldest
 * first, so a row where a field differs from the row before it is when that
 * value was adopted. The oldest row is what the router was originated with and
 * has no adopting operation.
 */
function finish(rows: HistoryRow[], router: string, truncated: boolean): Lineage {
    const oldestFirst = [...rows].reverse();

    const single = (pick: (v: NonNullable<HistoryRow["value"]>) => string | undefined): Held[] => {
        const held: Held[] = [];
        for (const [i, row] of oldestFirst.entries()) {
            const address = row.value ? pick(row.value) : undefined;
            if (!address || address === held[held.length - 1]?.address) continue;
            held.push({
                address,
                current: false,
                since: i === 0 ? null : (row.timestamp ?? null),
                op: i === 0 ? null : (row.operation?.hash ?? null),
            });
        }
        return mark(held);
    };

    // A factory is consed on, so each row's head is the one that row added.
    const factories: Held[] = [];
    for (const [i, row] of oldestFirst.entries()) {
        for (const address of row.value?.factories ?? []) {
            if (factories.some((f) => f.address === address)) continue;
            factories.push({
                address,
                current: false,
                since: i === 0 ? null : (row.timestamp ?? null),
                op: i === 0 ? null : (row.operation?.hash ?? null),
            });
        }
    }

    return {
        router,
        factories: mark(factories),
        marketplaces: single((v) => v.marketplace),
        registries: single((v) => v.registry),
        resolvers: single((v) => v.resolver),
        truncated,
    };
}

/** Newest first, with the head marked as the one in use. */
function mark(held: Held[]): Held[] {
    const newestFirst = [...held].reverse();
    return newestFirst.map((h, i) => ({ ...h, current: i === 0 }));
}
