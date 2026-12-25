/**
 * Server-side TzKT chain reader for the Genuary 2027 Collector's Cup.
 * Reads Genuary generators (including window admin history), marketplace lineage,
 * mint/buy/accepted-offer events with exact per-content fees, and pairwise plain
 * tez transfers inside the window, then delegates all counting to
 * `src/lib/genuary-cup-core.mjs`.
 */
import { cacheWrap } from "./cache";
import { CONTRACTS } from "./config";
import { fetchGenuaryEntries, runPool, tzktJson } from "./genuary-chain";
import {
    canonicalWalletPairKey,
    computeCollectorsCup,
    computeCupInputsHash,
    type CupChainTransfer,
    type CupConsoleInputs,
    type CupCountResult,
    type CupFinalResult,
    type CupGeneratorInput,
    type CupRawTransaction,
} from "./genuary-cup-core.mjs";
import { eventWindowEndIso } from "./genuary-draw-core.mjs";
import {
    getCupConsoleInputs,
    getCupFinalResult,
    getGenuaryWindowStartIso,
    safePublicRead,
    StoreUnavailableError,
} from "./genuary-store";
import { lineage } from "./router";

const PAGE_SIZE = 1000;
export const CHUNK_SIZE = 40;
const TX_CHUNK_SIZE = 100;

export interface TzktEventRow {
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
    counter?: number;
    nonce?: number | null;
    level: number;
    timestamp: string;
    status: string;
    sender?: { address?: string };
    target?: { address?: string };
    entrypoint?: string;
    parameter?: { entrypoint?: string } | null;
    amount?: number;
    bakerFee?: number;
    storageFee?: number;
    allocationFee?: number;
}

/**
 * An indexer read the count cannot stand without. `tzktJson` answers null when
 * TzKT does not, and a count made from the rows that did arrive would rank
 * collectors wrongly, so it throws the error `safePublicRead` answers with the
 * last good count.
 */
export async function cupRead<T>(path: string): Promise<T> {
    const rows = await tzktJson<T>(path);
    if (rows === null) throw new StoreUnavailableError(`TzKT did not answer ${path}`);
    return rows;
}

interface TzktStorageHistoryRow {
    level?: number;
    timestamp?: string;
    value?: { administrator?: string };
}

export function chunkArray<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size));
    }
    return out;
}

export async function fetchPaginatedEvents(baseQuery: string): Promise<TzktEventRow[]> {
    const out: TzktEventRow[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await cupRead<TzktEventRow[]>(
            `/v1/contracts/events?${baseQuery}&limit=${PAGE_SIZE}&offset=${offset}`,
        );
        if (page.length === 0) break;
        out.push(...page);
        if (page.length < PAGE_SIZE) break;
    }
    return out;
}

export async function fetchWindowAdmins(
    generator: string,
    windowStartIso: string,
    windowEndIso: string,
    stateLevel: number | null,
): Promise<string[]> {
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    const rows = await cupRead<TzktStorageHistoryRow[]>(
        `/v1/contracts/${generator}/storage/history?limit=100${levelQ}`,
    );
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

export async function fetchTransactionsByIds(
    ids: readonly number[],
): Promise<Map<number, TzktTxRow>> {
    const map = new Map<number, TzktTxRow>();
    const unique = [...new Set(ids.filter((id) => Number.isFinite(id)))];
    for (const chunk of chunkArray(unique, TX_CHUNK_SIZE)) {
        const rows = await cupRead<TzktTxRow[]>(
            `/v1/operations/transactions?id.in=${chunk.join(",")}&select=id,hash,counter,nonce,level,timestamp,status,sender,target,amount,bakerFee,storageFee,allocationFee`,
        );
        for (const row of rows) {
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
        const rows = await tzktJson<Array<{ id: number; hash: string }>>(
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

export async function fetchCandidateChainTransfers(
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
                const page = await cupRead<TzktTxRow[]>(
                    `/v1/operations/transactions?sender.in=${senderChunk.join(",")}&target.in=${targetChunk.join(",")}&status=applied&amount.gt=0&timestamp.ge=${encodeURIComponent(windowStartIso)}&timestamp.lt=${encodeURIComponent(windowEndIso)}${levelQ}&limit=${PAGE_SIZE}&offset=${offset}&select=id,hash,level,timestamp,status,sender,target,amount,parameter`,
                );
                if (page.length === 0) break;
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

/** The Cup's reading of `mint` events: the price paid plus their own call's network fees. */
function mintTransactions(
    events: readonly TzktEventRow[],
    txMap: ReadonlyMap<number, TzktTxRow>,
    contentIndexMap: ReadonlyMap<number, number>,
): CupRawTransaction[] {
    const out: CupRawTransaction[] = [];
    for (const ev of events) {
        const tx = typeof ev.transactionId === "number" ? txMap.get(ev.transactionId) : undefined;
        if (!tx || tx.status !== "applied") continue;
        const generator = ev.contract?.address ?? "";
        const buyer =
            typeof ev.payload?.buyer === "string" ? ev.payload.buyer : (tx.sender?.address ?? "");
        const paid = ev.payload?.paid ?? tx.amount ?? 0;
        const fees = (tx.bakerFee ?? 0) + (tx.storageFee ?? 0) + (tx.allocationFee ?? 0);
        out.push({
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
    return out;
}

/** One token's mint, for a count that was made before it landed. Null until TzKT has it. */
export async function fetchMintTransaction(
    generator: string,
    tokenId: string,
): Promise<CupRawTransaction | null> {
    const events = await fetchPaginatedEvents(
        `contract=${generator}&tag=mint&payload.token_id=${tokenId}`,
    );
    const txMap = await fetchTransactionsByIds(events.flatMap((ev) => ev.transactionId ?? []));
    const [mint] = mintTransactions(events, txMap, await fetchContentIndexByTxId(txMap));
    return mint ?? null;
}

/**
 * Fetches all Collector's Cup chain inputs and runs the pure shared core.
 */
export async function computeLiveCollectorsCup(options?: {
    windowStartIso?: string;
    stateLevel?: number | null;
    consoleInputs?: CupConsoleInputs;
}): Promise<CupCountResult> {
    const windowStartIso = options?.windowStartIso ?? getGenuaryWindowStartIso();
    const windowEndIso = eventWindowEndIso(windowStartIso);
    const stateLevel = options?.stateLevel ?? null;
    const [consoleInputs, entrySnap, routerLineage] = await Promise.all([
        options?.consoleInputs ? Promise.resolve(options.consoleInputs) : getCupConsoleInputs(),
        fetchGenuaryEntries(),
        lineage().catch(() => ({
            router: CONTRACTS.router,
            factories: [],
            marketplaces: [],
            registries: [],
            resolvers: [],
            truncated: false,
        })),
    ]);

    const marketplaces = [
        ...new Set(
            [
                ...routerLineage.marketplaces.map((m) => m.address),
                ...(CONTRACTS.marketplace ? [CONTRACTS.marketplace] : []),
            ].filter(Boolean),
        ),
    ];

    if (entrySnap.partial) {
        throw new StoreUnavailableError("The entry list came back without every factory.");
    }
    const activeGens = entrySnap.entries;
    const windowAdminsList = await runPool(activeGens, (e) =>
        fetchWindowAdmins(e.address, windowStartIso, windowEndIso, stateLevel),
    );

    const generators: CupGeneratorInput[] = [
        ...activeGens.map((e, i) => ({
            address: e.address,
            name: e.name,
            creators: e.creators,
            windowAdmins: windowAdminsList[i] ?? [],
            blocklisted: false,
        })),
        ...entrySnap.excluded.map((ex) => ({
            address: ex.address,
            name: ex.address,
            creators: [],
            windowAdmins: [],
            blocklisted: true,
        })),
    ];

    if (generators.length === 0) {
        return computeCollectorsCup({
            windowStartIso,
            stateLevel,
            generators: [],
            transactions: [],
            chainTransfers: [],
            consoleInputs,
        });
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

    transactions.push(...mintTransactions(mintEvents, txMap, contentIndexMap));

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

    return computeCollectorsCup({
        windowStartIso,
        stateLevel,
        generators,
        transactions,
        chainTransfers,
        consoleInputs,
    });
}

const lastGoodFinalByWindow = new Map<string, CupFinalResult>();
const lastGoodLiveByWindow = new Map<string, CupCountResult>();

/** Reset in-process last-good Cup caches (tests only). */
export function resetCupStandingsCacheForTesting(): void {
    lastGoodFinalByWindow.clear();
    lastGoodLiveByWindow.clear();
}

export interface CupStandingsDeps {
    readonly windowStartIso?: string;
    readonly readFinal?: () => Promise<{
        readonly data: CupFinalResult | null;
        readonly degraded: boolean;
    }>;
    readonly readInputs?: () => Promise<{
        readonly data: CupConsoleInputs;
        readonly degraded: boolean;
    }>;
    readonly readLive?: (
        windowStartIso: string,
        inputsHash: string,
        consoleInputs: CupConsoleInputs,
        fallback: CupCountResult,
    ) => Promise<{ readonly data: CupCountResult; readonly degraded: boolean }>;
}

/**
 * Resolves Collector's Cup standings while preserving degraded-store safety:
 * - A degraded read of the final result serves the last cached final result
 *   (or last good live result / empty fallback) and never falls back to a live
 *   recount that could replace a finalized result.
 * - A degraded read of console inputs skips recomputation so ineligible,
 *   disqualified, or excluded wallets cannot appear under an empty exclusion set.
 */
export async function resolveCachedCupStandings(deps: CupStandingsDeps = {}): Promise<{
    readonly data: CupCountResult;
    readonly finalResult: CupFinalResult | null;
    readonly degraded: boolean;
}> {
    const windowStartIso = deps.windowStartIso ?? getGenuaryWindowStartIso();
    const emptyFallback = computeCollectorsCup({
        windowStartIso,
        stateLevel: null,
        generators: [],
        transactions: [],
        chainTransfers: [],
        consoleInputs: {},
    });

    const finalRead = deps.readFinal
        ? await deps.readFinal()
        : await safePublicRead("cup:final", () => getCupFinalResult(), null);

    if (finalRead.data) {
        lastGoodFinalByWindow.set(windowStartIso, finalRead.data);
        return {
            data: finalRead.data,
            finalResult: finalRead.data,
            degraded: finalRead.degraded,
        };
    }

    if (finalRead.degraded) {
        const cachedFinal = lastGoodFinalByWindow.get(windowStartIso);
        if (cachedFinal) {
            return {
                data: cachedFinal,
                finalResult: cachedFinal,
                degraded: true,
            };
        }
        return {
            data: lastGoodLiveByWindow.get(windowStartIso) ?? emptyFallback,
            finalResult: null,
            degraded: true,
        };
    }

    // Confirmed non-finalized in the store (for example before close or after reopen).
    lastGoodFinalByWindow.delete(windowStartIso);

    const inputsRead = deps.readInputs
        ? await deps.readInputs()
        : await safePublicRead("cup:inputs", () => getCupConsoleInputs(), {});

    if (inputsRead.degraded) {
        return {
            data: lastGoodLiveByWindow.get(windowStartIso) ?? emptyFallback,
            finalResult: null,
            degraded: true,
        };
    }

    const inputsHash = computeCupInputsHash(inputsRead.data);
    const liveFallback = lastGoodLiveByWindow.get(windowStartIso) ?? emptyFallback;

    const liveRead = deps.readLive
        ? await deps.readLive(windowStartIso, inputsHash, inputsRead.data, liveFallback)
        : await safePublicRead(
              `cup:live:${windowStartIso}`,
              () =>
                  cacheWrap<CupCountResult>(
                      `genuary:cup:live:${windowStartIso}:${inputsHash}`,
                      () =>
                          computeLiveCollectorsCup({
                              windowStartIso,
                              consoleInputs: inputsRead.data,
                          }),
                      {
                          freshMs: 120_000,
                          l1Ms: 60_000,
                          redisTtlSec: 600,
                          staleOk: () => true,
                      },
                  ),
              liveFallback,
          );

    if (!liveRead.degraded) {
        lastGoodLiveByWindow.set(windowStartIso, liveRead.data);
    }

    return {
        data: liveRead.data,
        finalResult: null,
        degraded: liveRead.degraded,
    };
}

/**
 * Cached live courtesy standings for public site pages.
 * Serves the last good result when the store or TzKT is slow or unreachable.
 */
export async function getCachedCupStandings(): Promise<{
    readonly data: CupCountResult;
    readonly finalResult: CupFinalResult | null;
    readonly degraded: boolean;
}> {
    return resolveCachedCupStandings();
}
