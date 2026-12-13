/**
 * Server-side TzKT reader for the admin console's Genuary 2027 operations:
 * fetches router factories, offset-paginated generators, seal times, cutoff
 * blocks, historical metadata/collaborators, and runs live draw recomputations.
 */
import { ADDRESSES, tzktApi } from "./config";
import {
    computeDayDraw,
    dayCutoffIso,
    genuaryEntryDayCore,
    hasGenuaryTagCore,
    type DrawSeedBlock,
    type FrozenDrawResult,
    type PublishedEntryInput,
} from "@/lib/genuary-draw-core.mjs";
import { getAllDrawResults, getAllFreeEntries, getBlocklistAdditions } from "./genuary-store";

const GENUARY_START_MS = Date.parse("2027-01-01T00:00:00Z");
const GENUARY_END_MS = Date.parse("2027-02-01T00:00:00Z");
const CACHE_TTL_MS = 60_000;

export interface ChainScanSnapshot {
    readonly factories: string[];
    readonly publishedEntries: PublishedEntryInput[];
    readonly eligibleEntries: AdminGenuaryEntry[];
}

let cachedScan: { value: ChainScanSnapshot; expiresAt: number } | null = null;
let inflightScan: Promise<ChainScanSnapshot> | null = null;
const cutoffCache = new Map<number, { value: DrawSeedBlock | null; expiresAt: number }>();

export function invalidateAdminChainCache(): void {
    cachedScan = null;
    inflightScan = null;
}

export interface AdminGenuaryEntry {
    readonly address: string;
    readonly name: string;
    readonly sealedAt: string;
    readonly day: number;
    readonly tags: string[];
    readonly creators: string[];
}

function bytesToString(hex: string): string {
    const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
    if (!clean || clean.length % 2 !== 0) return "";
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return new TextDecoder().decode(bytes);
}

async function tzkt<T>(path: string): Promise<T | null> {
    try {
        const res = await fetch(`${tzktApi()}${path}`, {
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok || res.status === 204) return null;
        return (await res.json()) as T;
    } catch {
        return null;
    }
}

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

export async function fetchCutoffBlock(day: number): Promise<DrawSeedBlock | null> {
    const hit = cutoffCache.get(day);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
    const cutoff = dayCutoffIso(day);
    const qs = new URLSearchParams({
        "timestamp.ge": cutoff,
        "sort.asc": "level",
        limit: "1",
        select: "level,hash,timestamp",
    });
    const rows = await tzkt<DrawSeedBlock[]>(`/v1/blocks?${qs}`);
    const b = rows?.[0];
    const value = b && typeof b.hash === "string" && typeof b.level === "number" ? b : null;
    cutoffCache.set(day, { value, expiresAt: Date.now() + (value ? 3_600_000 : CACHE_TTL_MS) });
    return value;
}

interface TzktRow {
    address: string;
    alias?: string;
    firstActivityTime?: string;
    lastActivityTime?: string;
}

async function fetchFactoryGenerators(factory: string): Promise<TzktRow[]> {
    const out: TzktRow[] = [];
    const limit = 200;
    for (let offset = 0; ; offset += limit) {
        const page = await tzkt<TzktRow[]>(
            `/v1/contracts?creator=${factory}&sort.desc=firstActivityTime&limit=${limit}&offset=${offset}&select=address,alias,firstActivityTime,lastActivityTime`,
        );
        if (!page || page.length === 0) break;
        out.push(...page);
        if (page.length < limit) break;
    }
    return out;
}

async function fetchSealTime(c: TzktRow): Promise<string | null> {
    const txs = await tzkt<Array<{ timestamp?: string }>>(
        `/v1/operations/transactions?target=${c.address}&entrypoint=seal_code&status=applied&sort.asc=level&limit=1&select=timestamp`,
    );
    if (txs?.[0]?.timestamp) return txs[0].timestamp;
    const sealed = await tzkt<unknown>(`/v1/contracts/${c.address}/storage?path=art.code_sealed`);
    if (sealed === false) return null;
    return c.firstActivityTime ?? null;
}

async function fetchEntryDetails(
    c: TzktRow,
    sealedAt: string,
    cutoffLevel: number | null,
): Promise<PublishedEntryInput> {
    const levelParam = cutoffLevel !== null ? `level=${cutoffLevel}&` : "";
    const [metaRes, collab, admin] = await Promise.all([
        cutoffLevel !== null
            ? tzkt<Array<{ value?: unknown }>>(
                  `/v1/contracts/${c.address}/bigmaps/metadata/keys/content/updates?level.le=${cutoffLevel}&sort.desc=id&limit=1&select=value`,
              )
            : tzkt<{ value?: unknown }>(`/v1/contracts/${c.address}/bigmaps/metadata/keys/content`),
        tzkt<{ confirmed?: unknown }>(
            `/v1/contracts/${c.address}/storage?${levelParam}path=collab`,
        ),
        tzkt<unknown>(`/v1/contracts/${c.address}/storage?${levelParam}path=administrator`),
    ]);

    const hex = Array.isArray(metaRes) ? metaRes[0]?.value : metaRes?.value;
    let name = c.alias || c.address;
    let tags: unknown = [];
    if (typeof hex === "string" && hex) {
        try {
            const doc = JSON.parse(bytesToString(hex)) as { name?: unknown; tags?: unknown };
            if (typeof doc.name === "string" && doc.name) name = doc.name;
            tags = doc.tags ?? [];
        } catch {
            // Malformed JSON ignored.
        }
    }

    const confirmed = Array.isArray(collab?.confirmed)
        ? collab.confirmed.filter((a): a is string => typeof a === "string")
        : [];
    const sorted = [...confirmed].sort();
    const creators =
        sorted.length > 0
            ? typeof admin === "string" && sorted.includes(admin)
                ? [admin, ...sorted.filter((a) => a !== admin)]
                : sorted
            : typeof admin === "string"
              ? [admin]
              : [];

    return { address: c.address, name, sealedAt, tagsAtCutoff: tags, creators };
}

async function runScanChainEntries(): Promise<ChainScanSnapshot> {
    const [factories, blockAdditions] = await Promise.all([
        fetchFactories(),
        getBlocklistAdditions(),
    ]);
    if (factories.length === 0) {
        return { factories: [], publishedEntries: [], eligibleEntries: [] };
    }

    const pages = await Promise.all(factories.map((f) => fetchFactoryGenerators(f)));
    const byAddr = new Map<string, TzktRow>();
    for (const c of pages.flat()) {
        if (!c.address || byAddr.has(c.address)) continue;
        const firstMs = c.firstActivityTime ? Date.parse(c.firstActivityTime) : 0;
        const lastMs = c.lastActivityTime ? Date.parse(c.lastActivityTime) : 0;
        // Contracts active only before Jan 1 or originated from Feb 1 cannot be sealed in Jan 2027.
        if (firstMs >= GENUARY_END_MS) continue;
        if (lastMs > 0 && lastMs < GENUARY_START_MS) continue;
        byAddr.set(c.address, c);
    }

    const contracts = [...byAddr.values()];
    const sealedInJan: Array<{ contract: TzktRow; sealedAt: string; day: number }> = [];
    const batchSize = 8;
    for (let i = 0; i < contracts.length; i += batchSize) {
        const chunk = contracts.slice(i, i + batchSize);
        const times = await Promise.all(chunk.map((c) => fetchSealTime(c)));
        for (let j = 0; j < chunk.length; j++) {
            const sealedAt = times[j];
            const day = genuaryEntryDayCore(sealedAt);
            if (day !== null && sealedAt) {
                sealedInJan.push({ contract: chunk[j], sealedAt, day });
            }
        }
    }

    const cutoffLevels = new Map<number, number | null>();
    await Promise.all(
        [...new Set(sealedInJan.map((s) => s.day))].map(async (d) => {
            const blk = await fetchCutoffBlock(d);
            cutoffLevels.set(d, blk?.level ?? null);
        }),
    );

    const publishedEntries = await Promise.all(
        sealedInJan.map(({ contract, sealedAt, day }) =>
            fetchEntryDetails(contract, sealedAt, cutoffLevels.get(day) ?? null),
        ),
    );

    const blocked = new Set(Object.keys(blockAdditions));
    const eligibleEntries: AdminGenuaryEntry[] = [];
    for (const e of publishedEntries) {
        const day = genuaryEntryDayCore(e.sealedAt);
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
        });
    }

    return { factories, publishedEntries, eligibleEntries };
}

export async function scanChainEntries(force = false): Promise<ChainScanSnapshot> {
    if (!force && cachedScan && cachedScan.expiresAt > Date.now()) {
        return cachedScan.value;
    }
    if (!force && inflightScan) {
        return inflightScan;
    }
    const p = runScanChainEntries()
        .then((value) => {
            cachedScan = { value, expiresAt: Date.now() + CACHE_TTL_MS };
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
): Promise<{ result: FrozenDrawResult | null; error?: string }> {
    const seedBlock = await fetchCutoffBlock(day);
    if (!seedBlock) {
        return { result: null, error: `Cutoff block for Day ${day} does not exist yet.` };
    }
    const [{ factories, publishedEntries }, freeAll, resultsAll, blockAdditions] =
        await Promise.all([
            preScanned ? Promise.resolve(preScanned) : scanChainEntries(),
            getAllFreeEntries(),
            getAllDrawResults(),
            getBlocklistAdditions(),
        ]);

    const result = computeDayDraw({
        day,
        seedBlock,
        factories,
        publishedEntries,
        freeEntries: freeAll[day]?.entries ?? [],
        blockedAddresses: new Set(Object.keys(blockAdditions)),
        priorResults: Object.values(resultsAll).filter((r) => r.day < day),
        closedAt: closedAt ?? freeAll[day]?.closedAt ?? null,
    });
    return { result };
}
