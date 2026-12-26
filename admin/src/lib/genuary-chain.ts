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

function bytesToString(hex: string): string {
    const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
    if (!clean || clean.length % 2 !== 0) return "";
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return new TextDecoder().decode(bytes);
}

/**
 * Reads TzKT. Returns null only when TzKT answers that there is nothing there
 * (204 or 404). A network error, timeout or any other status throws, so a
 * close or a Cup finalize fails and is retried instead of treating an outage
 * as "no entries".
 */
async function tzkt<T>(path: string): Promise<T | null> {
    const res = await fetch(`${tzktApi()}${path}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) throw new Error(`TzKT ${res.status} for ${path.split("?")[0]}`);
    return (await res.json()) as T;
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

/**
 * Reads metadata and confirmed creators as of `cutoffLevel - 1` (the last
 * block before 00:00:00 UTC) so edits inside the cutoff block are excluded.
 */
async function fetchEntryDetails(
    c: TzktRow,
    sealedAt: string,
    cutoffLevel: number | null,
): Promise<PublishedEntryInput & { coverUrl?: string }> {
    const stateLevel = cutoffLevel !== null ? stateLevelForCutoff(cutoffLevel) : null;
    const levelParam = stateLevel !== null ? `level=${stateLevel}&` : "";
    const [metaRes, collab, admin] = await Promise.all([
        stateLevel !== null
            ? tzkt<Array<{ value?: unknown }>>(
                  `/v1/contracts/${c.address}/bigmaps/metadata/keys/content/updates?level.le=${stateLevel}&sort.desc=id&limit=1&select=value`,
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
    let coverUrl: string | undefined;
    if (typeof hex === "string" && hex) {
        try {
            const doc = JSON.parse(bytesToString(hex)) as {
                name?: unknown;
                tags?: unknown;
                displayUri?: unknown;
                thumbnailUri?: unknown;
            };
            if (typeof doc.name === "string" && doc.name) name = doc.name;
            tags = doc.tags ?? [];
            coverUrl = coverUrlFor(doc.displayUri ?? doc.thumbnailUri);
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

    return { address: c.address, name, sealedAt, tagsAtCutoff: tags, creators, coverUrl };
}

async function runScanChainEntries(forceCutoff = false): Promise<ChainScanSnapshot> {
    const windowStartIso = getGenuaryWindowStartIso();
    const windowStartMs = Date.parse(windowStartIso);
    const windowEndMs = Date.parse(eventWindowEndIso(windowStartIso));
    const [factories, blocked] = await Promise.all([fetchFactories(), getEffectiveBlocklistSet()]);
    if (factories.length === 0) {
        return { factories: [], publishedEntries: [], eligibleEntries: [] };
    }

    const pages = await Promise.all(factories.map((f) => fetchFactoryGenerators(f)));
    const byAddr = new Map<string, TzktRow>();
    for (const c of pages.flat()) {
        if (!c.address || byAddr.has(c.address)) continue;
        const firstMs = c.firstActivityTime ? Date.parse(c.firstActivityTime) : 0;
        const lastMs = c.lastActivityTime ? Date.parse(c.lastActivityTime) : 0;
        if (firstMs >= windowEndMs) continue;
        if (lastMs > 0 && lastMs < windowStartMs) continue;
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
            const day = genuaryEntryDayCore(sealedAt, windowStartIso);
            if (day !== null && sealedAt) {
                sealedInJan.push({ contract: chunk[j], sealedAt, day });
            }
        }
    }

    const cutoffLevels = new Map<number, number | null>();
    await Promise.all(
        [...new Set(sealedInJan.map((s) => s.day))].map(async (d) => {
            const blk = await fetchCutoffBlock(d, forceCutoff);
            cutoffLevels.set(d, blk?.level ?? null);
        }),
    );

    const publishedEntries = await Promise.all(
        sealedInJan.map(({ contract, sealedAt, day }) =>
            fetchEntryDetails(contract, sealedAt, cutoffLevels.get(day) ?? null),
        ),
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
