/**
 * Server-side TzKT chain reader for Genuary 2027 entries, seal times,
 * cutoff-block historical metadata/collaborators, and cutoff blocks.
 * Wrapped in `cacheWrap` so public pages stay fast and resilient.
 */
import { finishAfterResponse } from "./after-response";
import { BLOCKED_GENERATORS } from "./blocklist";
import { cacheWrap, peekCache } from "./cache";
import { tzktApi } from "./config";
import { fetchLiveCatalog, type GeneratorSummary } from "./generator";
import { dayCutoffIso, evaluateGenuaryEntry } from "./genuary";
import {
    eventWindowEndIso,
    genuaryEntryDayCore,
    stateLevelForCutoff,
    type DrawSeedBlock,
} from "./genuary-draw-core.mjs";
import {
    getEffectiveBlocklist,
    getGenuaryNow,
    getGenuaryWindowStartIso,
    revealedThroughDay,
    safePublicRead,
} from "./genuary-store";
import { allFactories, readAddresses } from "./router";
import { creatorsFromStorage, fetchGenerators, indexerFetch, type TzktContract } from "./tzkt";
import { bytesToString, ipfsImageUrl } from "@/utils/ipfs";

export interface GenuaryChainEntry {
    readonly address: string;
    readonly name: string;
    readonly sealedAt: string;
    readonly day: number;
    readonly browseDay: number | null;
    readonly tags: string[];
    readonly creators: string[];
    readonly coverUrl?: string;
    readonly generatorSummary?: GeneratorSummary;
}

export interface GenuaryExcludedEntry {
    readonly address: string;
    readonly day: number;
    readonly reason: "Blocklisted";
}

export interface GenuaryCatalogSnapshot {
    readonly factories: string[];
    readonly entries: GenuaryChainEntry[];
    readonly excluded: GenuaryExcludedEntry[];
    /** True when a factory's generator list failed to load, so entries may be missing. */
    readonly partial?: boolean;
    /** The chain's head when the scan began: everything up to it is in here. */
    readonly headLevel?: number;
    /** True when any read of the scan went unanswered, so one entry may be missing or misread. */
    readonly unsure?: boolean;
}

const CONCURRENCY = 6;
/** Addresses named in one TzKT query. */
export const CHUNK_SIZE = 40;

export function chunkArray<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size));
    }
    return out;
}

export async function runPool<T, R>(
    items: readonly T[],
    worker: (item: T) => Promise<R>,
): Promise<R[]> {
    const results = new Array<R>(items.length);
    let cursor = 0;
    async function next() {
        for (;;) {
            const idx = cursor++;
            if (idx >= items.length) return;
            results[idx] = await worker(items[idx]);
        }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => next()));
    return results;
}

/** Null for "nothing there" and for "no answer" alike. `onFailure` hears the second. */
export async function tzktJson<T>(path: string, onFailure?: () => void): Promise<T | null> {
    try {
        const res = await indexerFetch(`${tzktApi()}${path}`, { cache: "no-store" });
        if (res.status === 429 || res.status >= 500) onFailure?.();
        if (!res.ok || res.status === 204) return null;
        return (await res.json()) as T;
    } catch {
        onFailure?.();
        return null;
    }
}

/**
 * Fetches the first Tezos block at or after day N's UTC cutoff (Jan N+1 00:00 UTC).
 * Returns null when the cutoff block does not exist on chain yet.
 */
export async function fetchCutoffBlock(day: number): Promise<DrawSeedBlock | null> {
    const windowStartIso = getGenuaryWindowStartIso();
    const cutoff = dayCutoffIso(day, windowStartIso);
    return cacheWrap<DrawSeedBlock | null>(
        `genuary:cutoff:${windowStartIso}:${day}`,
        async () => {
            const qs = new URLSearchParams({
                "timestamp.ge": cutoff,
                "sort.asc": "level",
                limit: "1",
                select: "level,hash,timestamp",
            });
            const rows = await tzktJson<DrawSeedBlock[]>(`/v1/blocks?${qs}`);
            const block = rows?.[0];
            if (!block || typeof block.hash !== "string" || typeof block.level !== "number") {
                return null;
            }
            return { level: block.level, hash: block.hash, timestamp: block.timestamp };
        },
        {
            freshMs: 300_000,
            l1Ms: 60_000,
            redisTtlSec: 86_400,
            staleOk: (b) => b !== null,
        },
    );
}

interface SealInfo {
    readonly sealedAt: string | null;
}

/**
 * Determines when a generator's code was sealed:
 * 1. Applied `seal_code` transaction timestamp (when sealed after origination).
 * 2. Otherwise origination `firstActivityTime` when `art.code_sealed` is true
 *    or absent (v1 contracts were sealed at origination).
 */
async function fetchSealInfo(contract: TzktContract, fetcher: TzktJsonFetcher): Promise<SealInfo> {
    const txs = await fetcher<Array<{ timestamp?: string }>>(
        `/v1/operations/transactions?target=${contract.address}&entrypoint=seal_code&status=applied&sort.asc=level&limit=1&select=timestamp`,
    );
    if (txs?.[0]?.timestamp) {
        return { sealedAt: txs[0].timestamp };
    }
    const sealedFlag = await fetcher<unknown>(
        `/v1/contracts/${contract.address}/storage?path=art.code_sealed`,
    );
    if (sealedFlag === false) {
        return { sealedAt: null };
    }
    return { sealedAt: contract.firstActivityTime ?? null };
}

interface HistoricalMetadata {
    readonly name?: string;
    readonly tags?: unknown;
    readonly coverUrl?: string;
}

function decodeContentDoc(hexValue: unknown): HistoricalMetadata {
    if (typeof hexValue !== "string" || !hexValue) return {};
    try {
        const doc = JSON.parse(bytesToString(hexValue)) as {
            name?: unknown;
            tags?: unknown;
            displayUri?: unknown;
            thumbnailUri?: unknown;
        };
        const display =
            typeof doc.displayUri === "string"
                ? doc.displayUri
                : typeof doc.thumbnailUri === "string"
                  ? doc.thumbnailUri
                  : undefined;
        return {
            name: typeof doc.name === "string" ? doc.name : undefined,
            tags: doc.tags,
            coverUrl: display ? ipfsImageUrl(display) : undefined,
        };
    } catch {
        return {};
    }
}

export type TzktJsonFetcher = <T>(path: string) => Promise<T | null>;

/**
 * Reads a generator's metadata (`tags`, `name`, `coverUrl`) and confirmed
 * creators as of `cutoffLevel - 1` (the last block before 00:00:00 UTC).
 * When `cutoffLevel` is null (day still open), reads live chain state.
 */
export async function readMetadataAtCutoff(
    address: string,
    cutoffLevel: number | null,
    fetcher: TzktJsonFetcher = tzktJson,
): Promise<HistoricalMetadata> {
    if (cutoffLevel !== null) {
        const stateLevel = stateLevelForCutoff(cutoffLevel);
        const updates = await fetcher<Array<{ value?: unknown }>>(
            `/v1/contracts/${address}/bigmaps/metadata/keys/content/updates?level.le=${stateLevel}&sort.desc=id&limit=1&select=value`,
        );
        if (updates && updates.length > 0) {
            return decodeContentDoc(updates[0]?.value);
        }
        return {};
    }
    const current = await fetcher<{ value?: unknown }>(
        `/v1/contracts/${address}/bigmaps/metadata/keys/content`,
    );
    return decodeContentDoc(current?.value);
}

export async function readCreatorsAtCutoff(
    address: string,
    cutoffLevel: number | null,
    fetcher: TzktJsonFetcher = tzktJson,
): Promise<string[]> {
    const levelParam = cutoffLevel !== null ? `level=${stateLevelForCutoff(cutoffLevel)}&` : "";
    const [collab, admin] = await Promise.all([
        fetcher<{ confirmed?: unknown }>(
            `/v1/contracts/${address}/storage?${levelParam}path=collab`,
        ),
        fetcher<unknown>(`/v1/contracts/${address}/storage?${levelParam}path=administrator`),
    ]);
    return creatorsFromStorage(collab, admin) ?? [];
}

interface RawGenuaryCandidates {
    factories: string[];
    /** True when a factory's generator list failed to load; never cached. */
    partial?: boolean;
    headLevel?: number;
    unsure?: boolean;
    candidates: Array<{
        address: string;
        name: string;
        sealedAt: string;
        day: number;
        tagsAtCutoff: unknown;
        creators: string[];
        coverUrl?: string;
    }>;
}

function entriesCacheKey(windowStartIso: string): string {
    return `genuary:entries:v2:${windowStartIso}`;
}

function buildSnapshotFromCandidates(
    raw: RawGenuaryCandidates,
    blocked: ReadonlySet<string>,
    summaryByAddr: Map<string, GeneratorSummary>,
    windowStartIso: string,
): GenuaryCatalogSnapshot {
    const entries: GenuaryChainEntry[] = [];
    const excluded: GenuaryExcludedEntry[] = [];

    for (const c of raw.candidates) {
        const res = evaluateGenuaryEntry({
            address: c.address,
            sealedAtIso: c.sealedAt,
            tagsAtCutoff: c.tagsAtCutoff,
            blocked,
            windowStartIso,
        });
        if (!res.eligible) {
            if (res.reason === "Blocklisted" && res.day !== null) {
                excluded.push({ address: c.address, day: res.day, reason: "Blocklisted" });
            }
            continue;
        }
        const summary = summaryByAddr.get(c.address);
        entries.push({
            address: c.address,
            name: summary?.name || c.name,
            sealedAt: c.sealedAt,
            day: res.day,
            browseDay: res.browseDay,
            tags: Array.isArray(c.tagsAtCutoff)
                ? c.tagsAtCutoff.filter((t): t is string => typeof t === "string")
                : [],
            creators: c.creators.length > 0 ? c.creators : (summary?.artists ?? []),
            coverUrl: summary?.coverUrl || c.coverUrl,
            generatorSummary: summary,
        });
    }

    entries.sort((a, b) => b.sealedAt.localeCompare(a.sealedAt));
    return {
        factories: raw.factories,
        entries,
        excluded,
        partial: raw.partial,
        headLevel: raw.headLevel,
        unsure: raw.unsure,
    };
}

/**
 * Non-blocking cache lookup for generator pages. Returns the cached Genuary
 * entry snapshot when warm, or null on a cold cache while refreshing in the
 * background so generator pages never block on a chain scan.
 */
export async function getCachedGenuaryEntriesNonBlocking(): Promise<GenuaryCatalogSnapshot | null> {
    const windowStartIso = getGenuaryWindowStartIso();
    const hit = await peekCache<RawGenuaryCandidates>(entriesCacheKey(windowStartIso), {
        freshMs: 60_000,
        l1Ms: 30_000,
    });
    if (!hit) {
        void fetchGenuaryEntries().catch(() => {});
        return null;
    }
    if (hit.stale) {
        void fetchGenuaryEntries().catch(() => {});
    }
    const { data: blocked } = await safePublicRead(
        "chain:blocklist",
        () => getEffectiveBlocklist(),
        BLOCKED_GENERATORS,
    );
    return buildSnapshotFromCandidates(hit.data, blocked, new Map(), windowStartIso);
}

/**
 * Generator address to Genuary day, for the entry badge on every surface a
 * generator or piece shows. Reads the same non-blocking snapshot as generator
 * pages, so a cold cache returns an empty map while the scan warms.
 */
export async function getGenuaryEntryDays(): Promise<ReadonlyMap<string, number>> {
    const snap = await getCachedGenuaryEntriesNonBlocking().catch(() => null);
    const days = new Map<string, number>();
    if (!snap) return days;
    const maxRevealed = revealedThroughDay(getGenuaryNow());
    for (const entry of snap.entries) {
        if (entry.day <= maxRevealed) days.set(entry.address, entry.day);
    }
    return days;
}

/**
 * Scans all deduplicated router factories (offset-paginated, without storage)
 * and evaluates every generator sealed during the 31-day event window against its
 * day's cutoff block (`cutoffLevel - 1`) and the effective blocklist.
 */
export async function fetchGenuaryEntries(): Promise<GenuaryCatalogSnapshot> {
    const windowStartIso = getGenuaryWindowStartIso();
    const windowStartMs = Date.parse(windowStartIso);
    const windowEndMs = Date.parse(eventWindowEndIso(windowStartIso));

    const [{ data: blocked }, raw] = await Promise.all([
        safePublicRead("chain:blocklist", () => getEffectiveBlocklist(), BLOCKED_GENERATORS),
        cacheWrap<RawGenuaryCandidates>(
            entriesCacheKey(windowStartIso),
            async () => {
                let unsure = false;
                const missed = () => {
                    unsure = true;
                };
                const read: TzktJsonFetcher = (path) => tzktJson(path, missed);
                const headLevel = (await read<{ level?: number }>("/v1/head"))?.level;
                // `allFactories` names what it can of an unreadable router.
                await readAddresses().catch(missed);
                const factories = [...new Set(await allFactories())];
                if (factories.length === 0) return { factories: [], candidates: [], unsure: true };

                let partial = false;
                const pages = await Promise.all(
                    factories.map((f) =>
                        fetchGenerators(f, missed).catch(() => {
                            partial = true;
                            return [] as TzktContract[];
                        }),
                    ),
                );
                const byAddress = new Map<string, TzktContract>();
                for (const c of pages.flat()) {
                    if (!c.address || byAddress.has(c.address)) continue;
                    const firstMs = c.firstActivityTime ? Date.parse(c.firstActivityTime) : 0;
                    const lastMs = c.lastActivityTime ? Date.parse(c.lastActivityTime) : 0;
                    if (firstMs >= windowEndMs) continue;
                    if (lastMs > 0 && lastMs < windowStartMs) continue;
                    byAddress.set(c.address, c);
                }

                const contracts = [...byAddress.values()];
                const sealInfos = await runPool(contracts, async (c) => ({
                    contract: c,
                    ...(await fetchSealInfo(c, read)),
                }));

                const sealedInJan = sealInfos
                    .map((item) => ({
                        contract: item.contract,
                        sealedAt: item.sealedAt,
                        day: genuaryEntryDayCore(item.sealedAt, windowStartIso),
                    }))
                    .filter(
                        (item): item is { contract: TzktContract; sealedAt: string; day: number } =>
                            item.day !== null && item.sealedAt !== null,
                    );

                if (sealedInJan.length === 0) {
                    return { factories, candidates: [], partial, headLevel, unsure };
                }

                // Resolve cutoff blocks once per distinct day present.
                const distinctDays = [...new Set(sealedInJan.map((s) => s.day))];
                const cutoffByDay = new Map<number, number | null>();
                await Promise.all(
                    distinctDays.map(async (d) => {
                        const block = await fetchCutoffBlock(d);
                        cutoffByDay.set(d, block?.level ?? null);
                        const closed = Date.parse(dayCutoffIso(d, windowStartIso)) <= Date.now();
                        if (!block && closed) unsure = true;
                    }),
                );

                const candidates = await runPool(
                    sealedInJan,
                    async ({ contract, sealedAt, day }) => {
                        const cutoffLevel = cutoffByDay.get(day) ?? null;
                        const [meta, creators] = await Promise.all([
                            readMetadataAtCutoff(contract.address, cutoffLevel, read),
                            readCreatorsAtCutoff(contract.address, cutoffLevel, read),
                        ]);
                        return {
                            address: contract.address,
                            name: meta.name || contract.alias || contract.address,
                            sealedAt,
                            day,
                            tagsAtCutoff: meta.tags,
                            creators,
                            coverUrl: meta.coverUrl,
                        };
                    },
                );

                return { factories, candidates, partial, headLevel, unsure };
            },
            {
                freshMs: 60_000,
                l1Ms: 30_000,
                redisTtlSec: 3_600,
                // A scan that lost a factory's generator list must not be served as the event's entries.
                staleOk: (data) => !data.partial,
                keepAlive: finishAfterResponse,
            },
        ),
    ]);

    const liveCatalog = await fetchLiveCatalog().catch(() => ({
        generators: [] as GeneratorSummary[],
    }));
    const summaryByAddr = new Map(liveCatalog.generators.map((g) => [g.address, g]));

    return buildSnapshotFromCandidates(raw, blocked, summaryByAddr, windowStartIso);
}
