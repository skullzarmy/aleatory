/**
 * Server-side TzKT chain reader for the admin console's Collector's Cup tab
 * and finalization workflow. Uses the exact same counting core
 * (`admin/src/lib/genuary-cup-core.mjs`) as the public site and CLI script.
 */
import { ADDRESSES, tzktApi } from "./config";
import { scanChainEntries, type ChainScanSnapshot } from "./genuary-chain";
import {
    canonicalWalletPairKey,
    computeCollectorsCup,
    type CupChainTransfer,
    type CupConsoleInputs,
    type CupCountResult,
    type CupGeneratorInput,
    type CupRawTransaction,
} from "@/lib/genuary-cup-core.mjs";
import { eventWindowEndIso, hasGenuaryTagCore } from "@/lib/genuary-draw-core.mjs";
import {
    getCupConsoleInputs,
    getEffectiveBlocklistSet,
    getGenuaryWindowStartIso,
} from "./genuary-store";

const PAGE_SIZE = 1000;
const CHUNK_SIZE = 40;
const TX_CHUNK_SIZE = 100;
const CONCURRENCY = 6;
const LIVE_CACHE_TTL_MS = 60_000;

interface TzktEventRow {
    id?: number;
    level: number;
    timestamp: string;
    contract?: { address?: string };
    tag?: string;
    payload?: Record<string, unknown>;
    transactionId?: number;
}

interface TzktTxRow {
    id: number;
    hash: string;
    level: number;
    timestamp: string;
    status: string;
    sender?: { address?: string };
    target?: { address?: string };
    parameter?: { entrypoint?: string } | null;
    amount?: number;
    bakerFee?: number;
    storageFee?: number;
    allocationFee?: number;
}

interface TzktStorageHistoryRow {
    level?: number;
    timestamp?: string;
    value?: { administrator?: string; marketplace?: string };
}

let cachedLiveCup: {
    key: string;
    value: CupCountResult;
    expiresAt: number;
} | null = null;

export function invalidateAdminCupCache(): void {
    cachedLiveCup = null;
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
        signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) throw new Error(`TzKT ${res.status} for ${path.split("?")[0]}`);
    return (await res.json()) as T;
}

async function runPool<T, R>(items: readonly T[], worker: (item: T) => Promise<R>): Promise<R[]> {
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

function chunkArray<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size));
    }
    return out;
}

/**
 * Reads every marketplace the router has ever pointed at (including the one set
 * at origination) via router storage history, matching `lineage()` on the site.
 */
export async function fetchMarketplaceLineage(): Promise<string[]> {
    const out: string[] = [];
    if (ADDRESSES.router) {
        const storage = await tzkt<{ marketplace?: string }>(
            `/v1/contracts/${ADDRESSES.router}/storage`,
        );
        if (typeof storage?.marketplace === "string" && storage.marketplace) {
            out.push(storage.marketplace);
        }
        const limit = 100;
        for (let offset = 0; offset < 1000; offset += limit) {
            const page = await tzkt<TzktStorageHistoryRow[]>(
                `/v1/contracts/${ADDRESSES.router}/storage/history?limit=${limit}&offset=${offset}`,
            );
            if (!page || page.length === 0) break;
            for (const row of page) {
                const m = row.value?.marketplace;
                if (typeof m === "string" && m) out.push(m);
            }
            if (page.length < limit) break;
        }
    }
    if (ADDRESSES.marketplace) out.push(ADDRESSES.marketplace);
    return [...new Set(out)];
}

async function fetchPaginatedEvents(baseQuery: string): Promise<TzktEventRow[]> {
    const out: TzktEventRow[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await tzkt<TzktEventRow[]>(
            `/v1/contracts/events?${baseQuery}&limit=${PAGE_SIZE}&offset=${offset}`,
        );
        if (!page || page.length === 0) break;
        out.push(...page);
        if (page.length < PAGE_SIZE) break;
    }
    return out;
}

async function fetchWindowAdmins(
    generator: string,
    windowStartIso: string,
    windowEndIso: string,
    stateLevel: number | null,
): Promise<string[]> {
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    const rows = await tzkt<TzktStorageHistoryRow[]>(
        `/v1/contracts/${generator}/storage/history?limit=100${levelQ}`,
    );
    if (!rows || rows.length === 0) return [];
    const startMs = Date.parse(windowStartIso);
    const endMs = Date.parse(windowEndIso);
    const admins = new Set<string>();
    let latestBeforeStart: { ms: number; admin: string } | null = null;
    for (const row of rows) {
        const admin = row.value?.administrator;
        if (typeof admin !== "string" || !admin) continue;
        const ms = row.timestamp ? Date.parse(row.timestamp) : Number.NaN;
        if (!Number.isFinite(ms)) continue;
        if (ms < startMs) {
            if (!latestBeforeStart || ms > latestBeforeStart.ms) {
                latestBeforeStart = { ms, admin };
            }
        } else if (ms < endMs) {
            admins.add(admin);
        }
    }
    if (latestBeforeStart) admins.add(latestBeforeStart.admin);
    return [...admins];
}

async function fetchTransactionsByIds(ids: readonly number[]): Promise<Map<number, TzktTxRow>> {
    const map = new Map<number, TzktTxRow>();
    const unique = [...new Set(ids.filter((id) => Number.isFinite(id)))];
    for (const chunk of chunkArray(unique, TX_CHUNK_SIZE)) {
        const rows = await tzkt<TzktTxRow[]>(
            `/v1/operations/transactions?id.in=${chunk.join(",")}&select=id,hash,level,timestamp,status,sender,target,amount,bakerFee,storageFee,allocationFee`,
        );
        for (const row of rows ?? []) {
            map.set(row.id, row);
        }
    }
    return map;
}

async function fetchContentIndexByTxId(
    txMap: ReadonlyMap<number, TzktTxRow>,
): Promise<Map<number, number>> {
    const indexById = new Map<number, number>();
    const hashes = [...new Set([...txMap.values()].map((t) => t.hash).filter(Boolean))];
    for (const chunk of chunkArray(hashes, CHUNK_SIZE)) {
        const rows = await tzkt<Array<{ id: number; hash: string }>>(
            `/v1/operations/transactions?hash.in=${chunk.join(",")}&limit=1000&select=id,hash`,
        );
        const byHash = new Map<string, number[]>();
        for (const r of rows ?? []) {
            const list = byHash.get(r.hash) ?? [];
            list.push(r.id);
            byHash.set(r.hash, list);
        }
        for (const ids of byHash.values()) {
            ids.sort((a, b) => a - b);
            ids.forEach((id, idx) => indexById.set(id, idx));
        }
    }
    return indexById;
}

async function fetchOfferEventsForSales(
    sales: readonly { marketplace: string; offerId: string }[],
    stateLevel: number | null,
): Promise<Map<string, TzktEventRow>> {
    const out = new Map<string, TzktEventRow>();
    const byMarket = new Map<string, Set<string>>();
    for (const s of sales) {
        const set = byMarket.get(s.marketplace) ?? new Set<string>();
        set.add(s.offerId);
        byMarket.set(s.marketplace, set);
    }
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    for (const [market, offerIds] of byMarket.entries()) {
        const events = await fetchPaginatedEvents(`contract=${market}&tag=offer${levelQ}`);
        for (const ev of events) {
            const oid = ev.payload?.offer_id;
            if (oid === undefined || oid === null) continue;
            const key = `${market}:${String(oid)}`;
            if (offerIds.has(String(oid)) && !out.has(key)) {
                out.set(key, ev);
            }
        }
    }
    return out;
}

async function fetchCandidateChainTransfers(
    candidatePairs: ReadonlySet<string>,
    windowStartIso: string,
    windowEndIso: string,
    stateLevel: number | null,
): Promise<CupChainTransfer[]> {
    if (candidatePairs.size === 0) return [];
    const walletSet = new Set<string>();
    for (const pair of candidatePairs) {
        const [a, b] = pair.split("|");
        if (a) walletSet.add(a);
        if (b) walletSet.add(b);
    }
    const wallets = [...walletSet];
    const chunks = chunkArray(wallets, CHUNK_SIZE);
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    const out: CupChainTransfer[] = [];

    for (const senderChunk of chunks) {
        for (const targetChunk of chunks) {
            for (let offset = 0; ; offset += PAGE_SIZE) {
                const page = await tzkt<TzktTxRow[]>(
                    `/v1/operations/transactions?sender.in=${senderChunk.join(",")}&target.in=${targetChunk.join(",")}&status=applied&amount.gt=0&timestamp.ge=${encodeURIComponent(windowStartIso)}&timestamp.lt=${encodeURIComponent(windowEndIso)}${levelQ}&limit=${PAGE_SIZE}&offset=${offset}&select=id,hash,level,timestamp,status,sender,target,amount,parameter`,
                );
                if (!page || page.length === 0) break;
                for (const tx of page) {
                    const ep = tx.parameter?.entrypoint ?? null;
                    if (ep && ep !== "default") continue;
                    const from = tx.sender?.address ?? "";
                    const to = tx.target?.address ?? "";
                    if (!from || !to || from === to) continue;
                    // Every transfer between two field wallets is evidence; the core groups them.
                    out.push({
                        from,
                        to,
                        amountMutez: tx.amount ?? 0,
                        opHash: tx.hash,
                        timestamp: tx.timestamp,
                        level: tx.level,
                        status: tx.status,
                        entrypoint: ep,
                    });
                }
                if (page.length < PAGE_SIZE) break;
            }
        }
    }
    return out;
}

export async function computeAdminCollectorsCup(options?: {
    force?: boolean;
    stateLevel?: number | null;
    chain?: ChainScanSnapshot;
    consoleInputs?: CupConsoleInputs;
}): Promise<CupCountResult> {
    const windowStartIso = getGenuaryWindowStartIso();
    const windowEndIso = eventWindowEndIso(windowStartIso);
    const stateLevel = options?.stateLevel ?? null;
    const cacheKey = `${windowStartIso}:${stateLevel ?? "live"}`;

    if (!options?.force && stateLevel === null && cachedLiveCup) {
        if (cachedLiveCup.key === cacheKey && cachedLiveCup.expiresAt > Date.now()) {
            return cachedLiveCup.value;
        }
    }

    const [consoleInputs, chain, blockedSet, marketplaces] = await Promise.all([
        options?.consoleInputs ? Promise.resolve(options.consoleInputs) : getCupConsoleInputs(),
        options?.chain ? Promise.resolve(options.chain) : scanChainEntries(Boolean(options?.force)),
        getEffectiveBlocklistSet(),
        fetchMarketplaceLineage(),
    ]);

    const nameByAddr = new Map(chain.eligibleEntries.map((e) => [e.address, e.name]));
    const qualifyingPublished = chain.publishedEntries.filter((p) =>
        hasGenuaryTagCore(p.tagsAtCutoff),
    );
    const windowAdminsList = await runPool(qualifyingPublished, (p) =>
        blockedSet.has(p.address)
            ? Promise.resolve<string[]>([])
            : fetchWindowAdmins(p.address, windowStartIso, windowEndIso, stateLevel),
    );

    const generators: CupGeneratorInput[] = qualifyingPublished.map((p, idx) => ({
        address: p.address,
        name: nameByAddr.get(p.address) ?? p.address,
        creators: p.creators,
        windowAdmins: windowAdminsList[idx] ?? [],
        blocklisted: blockedSet.has(p.address),
    }));

    if (generators.length === 0) {
        const empty = computeCollectorsCup({
            windowStartIso,
            stateLevel,
            generators: [],
            transactions: [],
            chainTransfers: [],
            consoleInputs,
        });
        if (stateLevel === null) {
            cachedLiveCup = {
                key: cacheKey,
                value: empty,
                expiresAt: Date.now() + LIVE_CACHE_TTL_MS,
            };
        }
        return empty;
    }

    const genSet = new Set(generators.map((g) => g.address));
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    const timeQ = `timestamp.ge=${encodeURIComponent(windowStartIso)}&timestamp.lt=${encodeURIComponent(windowEndIso)}${levelQ}`;

    const mintEvents: TzktEventRow[] = [];
    for (const chunk of chunkArray([...genSet], CHUNK_SIZE)) {
        const rows = await fetchPaginatedEvents(`contract.in=${chunk.join(",")}&tag=mint&${timeQ}`);
        mintEvents.push(...rows);
    }

    const saleEvents: TzktEventRow[] = [];
    for (const chunk of chunkArray(marketplaces, CHUNK_SIZE)) {
        const rows = await fetchPaginatedEvents(`contract.in=${chunk.join(",")}&tag=sale&${timeQ}`);
        for (const ev of rows) {
            const col = ev.payload?.collection;
            if (typeof col === "string" && genSet.has(col)) {
                saleEvents.push(ev);
            }
        }
    }

    const offerLookups: { marketplace: string; offerId: string }[] = [];
    for (const ev of saleEvents) {
        const market = ev.contract?.address;
        const oid = ev.payload?.offer_id;
        if (market && oid !== undefined && oid !== null) {
            offerLookups.push({ marketplace: market, offerId: String(oid) });
        }
    }
    const offerEventsMap = await fetchOfferEventsForSales(offerLookups, stateLevel);

    const txIds: number[] = [];
    for (const ev of mintEvents) {
        if (typeof ev.transactionId === "number") txIds.push(ev.transactionId);
    }
    for (const ev of saleEvents) {
        if (typeof ev.transactionId === "number") txIds.push(ev.transactionId);
    }
    for (const ev of offerEventsMap.values()) {
        if (typeof ev.transactionId === "number") txIds.push(ev.transactionId);
    }

    const txMap = await fetchTransactionsByIds(txIds);
    const contentIndexMap = await fetchContentIndexByTxId(txMap);

    const transactions: CupRawTransaction[] = [];

    for (const ev of mintEvents) {
        const tx = typeof ev.transactionId === "number" ? txMap.get(ev.transactionId) : undefined;
        if (!tx || tx.status !== "applied") continue;
        const generator = ev.contract?.address ?? "";
        const buyer =
            typeof ev.payload?.buyer === "string" ? ev.payload.buyer : (tx.sender?.address ?? "");
        const paid = ev.payload?.paid ?? tx.amount ?? 0;
        const fees = (tx.bakerFee ?? 0) + (tx.storageFee ?? 0) + (tx.allocationFee ?? 0);
        transactions.push({
            wallet: buyer,
            generator,
            tokenId: String(ev.payload?.token_id ?? ""),
            kind: "mint",
            amountMutez: String(paid),
            feesMutez: fees,
            opHash: tx.hash,
            opId: tx.id,
            contentIndex: contentIndexMap.get(tx.id) ?? 0,
            timestamp: tx.timestamp,
            level: tx.level,
            status: tx.status,
        });
    }

    for (const ev of saleEvents) {
        const tx = typeof ev.transactionId === "number" ? txMap.get(ev.transactionId) : undefined;
        if (!tx || tx.status !== "applied") continue;
        const market = ev.contract?.address ?? "";
        const generator = typeof ev.payload?.collection === "string" ? ev.payload.collection : "";
        const buyer = typeof ev.payload?.buyer === "string" ? ev.payload.buyer : "";
        const seller = typeof ev.payload?.seller === "string" ? ev.payload.seller : "";
        const price = ev.payload?.price ?? 0;
        const tokenId = String(ev.payload?.token_id ?? "");

        if (ev.payload?.offer_id !== undefined && ev.payload?.offer_id !== null) {
            const offerEv = offerEventsMap.get(`${market}:${String(ev.payload.offer_id)}`);
            const offerTx =
                typeof offerEv?.transactionId === "number"
                    ? txMap.get(offerEv.transactionId)
                    : undefined;
            const offerFees = offerTx
                ? (offerTx.bakerFee ?? 0) + (offerTx.storageFee ?? 0) + (offerTx.allocationFee ?? 0)
                : 0;
            transactions.push({
                wallet: buyer,
                generator,
                tokenId,
                kind: "offer",
                amountMutez: String(price),
                feesMutez: offerFees,
                opHash: tx.hash,
                opId: tx.id,
                contentIndex: contentIndexMap.get(tx.id) ?? 0,
                timestamp: tx.timestamp,
                level: tx.level,
                status: tx.status,
                seller,
                offerOpHash: offerTx?.hash,
                marketplace: market,
            });
        } else if (ev.payload?.listing_id !== undefined && ev.payload?.listing_id !== null) {
            const fees = (tx.bakerFee ?? 0) + (tx.storageFee ?? 0) + (tx.allocationFee ?? 0);
            transactions.push({
                wallet: buyer,
                generator,
                tokenId,
                kind: "buy",
                amountMutez: String(price),
                feesMutez: fees,
                opHash: tx.hash,
                opId: tx.id,
                contentIndex: contentIndexMap.get(tx.id) ?? 0,
                timestamp: tx.timestamp,
                level: tx.level,
                status: tx.status,
                seller,
                marketplace: market,
            });
        }
    }

    const genCreatorsMap = new Map<string, Set<string>>();
    for (const g of generators) {
        genCreatorsMap.set(g.address, new Set([...g.creators, ...(g.windowAdmins ?? [])]));
    }
    const candidatePairs = new Set<string>();
    for (const tx of transactions) {
        if (tx.kind === "mint") {
            for (const c of genCreatorsMap.get(tx.generator) ?? []) {
                if (c !== tx.wallet) candidatePairs.add(canonicalWalletPairKey(tx.wallet, c));
            }
        } else if (tx.seller && tx.seller !== tx.wallet) {
            candidatePairs.add(canonicalWalletPairKey(tx.wallet, tx.seller));
        }
    }

    const chainTransfers = await fetchCandidateChainTransfers(
        candidatePairs,
        windowStartIso,
        windowEndIso,
        stateLevel,
    );

    const result = computeCollectorsCup({
        windowStartIso,
        stateLevel,
        generators,
        transactions,
        chainTransfers,
        consoleInputs,
    });

    if (stateLevel === null) {
        cachedLiveCup = { key: cacheKey, value: result, expiresAt: Date.now() + LIVE_CACHE_TTL_MS };
    }
    return result;
}
