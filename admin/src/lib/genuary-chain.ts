/**
 * Server-side TzKT reader for the admin console's Genuary 2027 operations:
 * fetches router factories, offset-paginated generators, seal times, cutoff
 * blocks (and finality checks), historical metadata/collaborators at
 * `cutoffLevel - 1`, live draw recomputations, and on-chain payout verification.
 */
import { ADDRESSES, NETWORK, SITE_URL, tzktApi } from "./config";
import {
    computeDayDraw,
    dayCutoffIso,
    eventWindowEndIso,
    genuaryEntryDayCore,
    hasGenuaryTagCore,
    stateLevelForCutoff,
    type DrawSeedBlock,
    type FrozenDrawResult,
    type PayoutTransfer,
    type PublishedEntryInput,
} from "@/lib/genuary-draw-core.mjs";
import { paced, readSealed } from "@/lib/genuary-entry-read.mjs";
import {
    getAllDrawResults,
    getAllForfeits,
    getAllFreeEntries,
    getEffectiveBlocklistSet,
    getEffectiveIneligibleSet,
    getGenuaryWindowStartIso,
} from "./genuary-store";

const CACHE_TTL_MS = 60_000;

export interface AdminGenuaryEntry {
    readonly address: string;
    readonly name: string;
    readonly sealedAt: string;
    readonly day: number;
    readonly tags: string[];
    readonly creators: string[];
    /** The cover the artist chose, small, from the site's own image route. */
    readonly coverUrl?: string;
}

/** A pinned cover as the site serves it, resized. Empty for anything that is not one. */
export function coverUrlFor(uri: unknown): string | undefined {
    const cid = typeof uri === "string" ? /^ipfs:\/\/([A-Za-z0-9]{46,64})$/.exec(uri)?.[1] : null;
    if (!cid) return undefined;
    const query = new URLSearchParams({ url: `/api/img/${cid}`, w: "256", q: "75" });
    return `${SITE_URL[NETWORK]}/_next/image?${query}`;
}

export interface ChainScanSnapshot {
    readonly factories: string[];
    readonly publishedEntries: PublishedEntryInput[];
    readonly eligibleEntries: AdminGenuaryEntry[];
}

let cachedScan: { windowStartIso: string; value: ChainScanSnapshot; expiresAt: number } | null =
    null;
let inflightScan: Promise<ChainScanSnapshot> | null = null;
const cutoffCache = new Map<string, { value: DrawSeedBlock | null; expiresAt: number }>();

export function invalidateAdminChainCache(): void {
    cachedScan = null;
    inflightScan = null;
}

/**
 * Reads TzKT. Returns null only when TzKT answers that there is nothing there
 * (204 or 404). A network error, timeout or any other status is asked again and
 * then throws, so a close or a Cup finalize fails and is retried instead of
 * treating an outage as "no entries".
 */
export const tzkt = paced(
    async <T>(path: string): Promise<T | null> => {
        const res = await fetch(`${tzktApi()}${path}`, {
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 204 || res.status === 404) return null;
        if (!res.ok) throw new Error(`TzKT ${res.status} for ${path.split("?")[0]}`);
        return (await res.json()) as T;
    },
    100,
    3,
);

export async function fetchFactories(): Promise<string[]> {
    const out: string[] = [];
    if (ADDRESSES.router) {
        const storage = await tzkt<{
            factories?: unknown;
            factory?: unknown;
            current_factory?: unknown;
        }>(`/v1/contracts/${ADDRESSES.router}/storage`);
        if (Array.isArray(storage?.factories)) {
            for (const f of storage.factories) {
                if (typeof f === "string") out.push(f);
            }
        }
        if (typeof storage?.factory === "string") out.push(storage.factory);
        if (typeof storage?.current_factory === "string") out.push(storage.current_factory);
    }
    if (out.length === 0 && ADDRESSES.factory) out.push(ADDRESSES.factory);
    return [...new Set(out)];
}

export async function fetchCutoffBlock(day: number, force = false): Promise<DrawSeedBlock | null> {
    const windowStartIso = getGenuaryWindowStartIso();
    const cacheKey = `${windowStartIso}:${day}`;
    if (!force) {
        const hit = cutoffCache.get(cacheKey);
        if (hit && hit.expiresAt > Date.now()) return hit.value;
    }
    const cutoff = dayCutoffIso(day, windowStartIso);
    const qs = new URLSearchParams({
        "timestamp.ge": cutoff,
        "sort.asc": "level",
        limit: "1",
        select: "level,hash,timestamp",
    });
    const rows = await tzkt<DrawSeedBlock[]>(`/v1/blocks?${qs}`);
    const b = rows?.[0];
    const value = b && typeof b.hash === "string" && typeof b.level === "number" ? b : null;
    cutoffCache.set(cacheKey, {
        value,
        expiresAt: Date.now() + (value ? 3_600_000 : CACHE_TTL_MS),
    });
    return value;
}

export async function fetchHeadLevel(): Promise<number | null> {
    const head = await tzkt<{ level?: unknown }>("/v1/head");
    return typeof head?.level === "number" ? head.level : null;
}

/**
 * Verifies the cutoff block for `day` exists and has settled with at least 2
 * blocks after it (and TzKT's head is at least 2 blocks past the cutoff block).
 */
export async function checkCutoffFinality(
    day: number,
): Promise<
    | { settled: true; seedBlock: DrawSeedBlock; headLevel: number }
    | { settled: false; reason: string }
> {
    const seedBlock = await fetchCutoffBlock(day, true);
    if (!seedBlock) {
        return {
            settled: false,
            reason: "Waiting for the cutoff block to settle. Try again in a minute.",
        };
    }
    const [headLevel, afterBlocks] = await Promise.all([
        fetchHeadLevel(),
        tzkt<number[]>(`/v1/blocks?level.gt=${seedBlock.level}&limit=2&select=level`),
    ]);
    if (
        headLevel === null ||
        headLevel < seedBlock.level + 2 ||
        !Array.isArray(afterBlocks) ||
        afterBlocks.length < 2
    ) {
        return {
            settled: false,
            reason: "Waiting for the cutoff block to settle. Try again in a minute.",
        };
    }
    return { settled: true, seedBlock, headLevel };
}

async function runScanChainEntries(forceCutoff = false): Promise<ChainScanSnapshot> {
    const windowStartIso = getGenuaryWindowStartIso();
    const [factories, blocked] = await Promise.all([fetchFactories(), getEffectiveBlocklistSet()]);
    if (factories.length === 0) {
        return { factories: [], publishedEntries: [], eligibleEntries: [] };
    }

    const sealed = await readSealed(tzkt, factories, {
        windowStartIso,
        windowEndIso: eventWindowEndIso(windowStartIso),
        dayOf: (sealedAt) => genuaryEntryDayCore(sealedAt, windowStartIso),
        stateLevelOf: async (day) => {
            const cutoff = await fetchCutoffBlock(day, forceCutoff);
            return cutoff === null ? null : stateLevelForCutoff(cutoff.level);
        },
    });
    const publishedEntries = sealed.map(
        ({ cover, day: _, ...entry }): PublishedEntryInput & { coverUrl?: string } => ({
            ...entry,
            coverUrl: coverUrlFor(cover),
        }),
    );

    const eligibleEntries: AdminGenuaryEntry[] = [];
    for (const e of publishedEntries) {
        const day = genuaryEntryDayCore(e.sealedAt, windowStartIso);
        if (day === null || !e.sealedAt) continue;
        if (blocked.has(e.address)) continue;
        if (!hasGenuaryTagCore(e.tagsAtCutoff)) continue;
        eligibleEntries.push({
            address: e.address,
            name: e.name || e.address,
            sealedAt: e.sealedAt,
            day,
            tags: Array.isArray(e.tagsAtCutoff)
                ? e.tagsAtCutoff.filter((t): t is string => typeof t === "string")
                : [],
            creators: [...e.creators],
            coverUrl: e.coverUrl,
        });
    }

    return { factories, publishedEntries, eligibleEntries };
}

export async function scanChainEntries(force = false): Promise<ChainScanSnapshot> {
    const windowStartIso = getGenuaryWindowStartIso();
    if (
        !force &&
        cachedScan &&
        cachedScan.windowStartIso === windowStartIso &&
        cachedScan.expiresAt > Date.now()
    ) {
        return cachedScan.value;
    }
    if (!force && inflightScan) {
        return inflightScan;
    }
    const p = runScanChainEntries(force)
        .then((value) => {
            cachedScan = { windowStartIso, value, expiresAt: Date.now() + CACHE_TTL_MS };
            inflightScan = null;
            return value;
        })
        .catch((err) => {
            inflightScan = null;
            throw err;
        });
    inflightScan = p;
    return p;
}

export async function recomputeDayDrawAdmin(
    day: number,
    closedAt: string | null = null,
    preScanned?: ChainScanSnapshot,
    seedBlockOverride?: DrawSeedBlock,
    lockedFreeEntriesOverride?: readonly {
        address: string;
        workUrl?: string;
        receivedAt?: string;
    }[],
): Promise<{ result: FrozenDrawResult | null; error?: string }> {
    const windowStartIso = getGenuaryWindowStartIso();
    const seedBlock = seedBlockOverride ?? (await fetchCutoffBlock(day));
    if (!seedBlock) {
        return { result: null, error: `Cutoff block for Day ${day} does not exist yet.` };
    }
    const freeAll = lockedFreeEntriesOverride ? null : await getAllFreeEntries();
    const effectiveClosedAt = closedAt ?? freeAll?.[day]?.closedAt ?? null;
    const [{ factories, publishedEntries }, resultsAll, forfeitsAll, blocked, ineligible] =
        await Promise.all([
            preScanned ? Promise.resolve(preScanned) : scanChainEntries(),
            getAllDrawResults(),
            getAllForfeits(),
            getEffectiveBlocklistSet(effectiveClosedAt),
            getEffectiveIneligibleSet(effectiveClosedAt),
        ]);

    const result = computeDayDraw({
        day,
        seedBlock,
        factories,
        publishedEntries,
        freeEntries: lockedFreeEntriesOverride ?? freeAll?.[day]?.entries ?? [],
        blockedAddresses: blocked,
        ineligibleAddresses: ineligible,
        priorResults: Object.values(resultsAll).filter((r) => r.day < day),
        forfeits: Object.values(forfeitsAll),
        closedAt: effectiveClosedAt,
        windowStartIso,
    });
    return { result };
}

interface TzktTransactionOp {
    hash?: string;
    timestamp?: string;
    status?: string;
    sender?: { address?: string };
    target?: { address?: string };
    amount?: number;
}

/**
 * Checks TzKT for any applied transaction batch sent by `sender` at or after
 * `sinceIso` whose `(recipient, amountMutez)` multiset matches
 * `expectedTransfers`. Throws if TzKT is unreachable so callers never cancel
 * or replace an external batch while blind to the chain.
 */
export async function findMatchingPayoutOperationOnChain(input: {
    sender: string;
    sinceIso: string;
    expectedTransfers: readonly PayoutTransfer[];
    fetcher?: <T>(path: string) => Promise<T | null>;
}): Promise<{ opHash: string; timestamp: string | null } | null> {
    if (!input.sender || input.expectedTransfers.length === 0) return null;
    const runFetch = input.fetcher ?? tzkt;
    const query =
        `/v1/operations/transactions?sender=${encodeURIComponent(input.sender)}` +
        `&timestamp.ge=${encodeURIComponent(input.sinceIso)}` +
        `&status=applied&limit=1000&sort.asc=id`;
    const ops = await runFetch<TzktTransactionOp[]>(query);
    if (!ops || !Array.isArray(ops)) {
        throw new Error(
            "Could not reach TzKT to verify whether the exported payout was already sent on chain.",
        );
    }

    const expectedPairs = input.expectedTransfers
        .map((t) => `${t.recipient}:${t.amountMutez}`)
        .sort();

    const byHash = new Map<string, TzktTransactionOp[]>();
    for (const op of ops) {
        if (!op.hash || op.status !== "applied") continue;
        if (op.sender?.address !== input.sender) continue;
        const list = byHash.get(op.hash) ?? [];
        list.push(op);
        byHash.set(op.hash, list);
    }

    for (const [opHash, group] of byHash.entries()) {
        if (group.length !== expectedPairs.length) continue;
        const actualPairs = group
            .map((op) => `${op.target?.address ?? ""}:${Number(op.amount ?? 0)}`)
            .sort();
        if (actualPairs.every((v, idx) => v === expectedPairs[idx])) {
            return { opHash, timestamp: group[0]?.timestamp ?? null };
        }
    }
    return null;
}

/**
 * Verifies a signed payout batch operation on chain via TzKT:
 * - all transactions in the operation are `applied`
 * - sender matches the admin wallet that initiated the payout
 * - the multiset of `(recipient, amountMutez)` matches the planned transfers exactly
 */
export async function verifyPayoutOperationOnChain(input: {
    opHash: string;
    expectedSender: string;
    expectedTransfers: readonly PayoutTransfer[];
    fetcher?: <T>(path: string) => Promise<T | null>;
}): Promise<
    { status: "pending" } | { status: "confirmed" } | { status: "mismatch"; details: string[] }
> {
    const runFetch = input.fetcher ?? tzkt;
    const ops = await runFetch<TzktTransactionOp[]>(
        `/v1/operations/transactions/${encodeURIComponent(input.opHash)}`,
    );
    if (!ops || !Array.isArray(ops) || ops.length === 0) {
        return { status: "pending" };
    }

    const details: string[] = [];
    for (const op of ops) {
        if (op.status !== "applied") {
            details.push(`Transaction status is "${op.status ?? "unknown"}" (expected applied).`);
        }
        const sender = op.sender?.address ?? "";
        if (sender !== input.expectedSender) {
            details.push(`Sender ${sender || "(unknown)"} does not match ${input.expectedSender}.`);
        }
    }

    const actualPairs = ops
        .map((op) => `${op.target?.address ?? ""}:${Number(op.amount ?? 0)}`)
        .sort();
    const expectedPairs = input.expectedTransfers
        .map((t) => `${t.recipient}:${t.amountMutez}`)
        .sort();

    if (
        actualPairs.length !== expectedPairs.length ||
        actualPairs.some((v, idx) => v !== expectedPairs[idx])
    ) {
        details.push(
            `Transfers on chain (${actualPairs.length}) do not match planned payout (${expectedPairs.length}).`,
        );
    }

    if (details.length > 0) {
        return { status: "mismatch", details };
    }
    return { status: "confirmed" };
}
