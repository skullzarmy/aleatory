/**
 * Server-side TzKT chain reader for the Genuary 2027 Collector's Cup.
 * Reads Genuary generators (including window admin history), marketplace lineage,
 * mint/buy/accepted-offer events with exact per-content fees, and plain tez
 * transfers between wallets inside the window. `genuary-cup-ledger.ts` keeps what
 * is read, and `src/lib/genuary-cup-core.mjs` does all counting.
 */
import { finishAfterResponse } from "./after-response";
import { cacheWrap } from "./cache";
import { CONTRACTS } from "./config";
import { CHUNK_SIZE, chunkArray, fetchGenuaryEntries, runPool, tzktJson } from "./genuary-chain";
import {
    computeCollectorsCup,
    computeCupInputsHash,
    type CupChainTransfer,
    type CupConsoleInputs,
    type CupCountResult,
    type CupFinalResult,
    type CupRawTransaction,
} from "./genuary-cup-core.mjs";
import { countFromLedger, type CupLedgerSource, type LedgerRow } from "./genuary-cup-ledger";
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
const TX_CHUNK_SIZE = 100;

export interface TzktEventRow {
    id: number;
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

/** Blocks a Tezos head can still replace. */
const FINALITY = 2;

/** The newest block no reorganization can replace. */
export async function fetchFinalizedLevel(): Promise<number> {
    const head = await cupRead<{ level?: number }>("/v1/head");
    if (typeof head.level !== "number") {
        throw new StoreUnavailableError("TzKT sent no head level");
    }
    return head.level - FINALITY;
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
        if (stateLevel !== null && row.level !== undefined && row.level > stateLevel) continue;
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
    const byHash = new Map<string, number[]>();
    for (const chunk of chunkArray(hashes, CHUNK_SIZE)) {
        for (let offset = 0; ; offset += PAGE_SIZE) {
            const rows = await cupRead<Array<{ id: number; hash: string }>>(
                `/v1/operations/transactions?hash.in=${chunk.join(",")}&limit=${PAGE_SIZE}&offset=${offset}&select=id,hash`,
            );
            for (const r of rows) byHash.set(r.hash, [...(byHash.get(r.hash) ?? []), r.id]);
            if (rows.length < PAGE_SIZE) break;
        }
    }
    for (const ids of byHash.values()) {
        ids.sort((x, y) => x - y);
        ids.forEach((id, idx) => indexById.set(id, idx));
    }
    return indexById;
}

/** The event that placed one offer, which its acceptance names by id. */
async function fetchOfferEvent(marketplace: string, offerId: string): Promise<TzktEventRow | null> {
    const events = await fetchPaginatedEvents(
        `contract=${marketplace}&tag=offer&payload.offer_id=${encodeURIComponent(offerId)}`,
    );
    return events[0] ?? null;
}

/** Plain transfers from `senders` to `targets`, or to anybody when null, in block order. */
async function fetchPlainTransfers(
    senders: readonly string[],
    targets: readonly string[] | null,
    rangeQ: string,
): Promise<LedgerRow<CupChainTransfer>[]> {
    const targetQ = targets ? `&target.in=${targets.join(",")}` : "";
    const out: LedgerRow<CupChainTransfer>[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await cupRead<TzktTxRow[]>(
            `/v1/operations/transactions?sender.in=${senders.join(",")}${targetQ}&status=applied&amount.gt=0&${rangeQ}&limit=${PAGE_SIZE}&offset=${offset}&select=id,hash,level,timestamp,status,sender,target,amount,parameter`,
        );
        for (const tx of page) {
            const ep = tx.parameter?.entrypoint ?? null;
            if (ep && ep !== "default") continue;
            const from = tx.sender?.address ?? "";
            const to = tx.target?.address ?? "";
            if (!from || !to || from === to) continue;
            out.push({
                id: tx.id,
                row: {
                    from,
                    to,
                    amountMutez: tx.amount ?? 0,
                    opHash: tx.hash,
                    timestamp: tx.timestamp,
                    level: tx.level,
                    status: tx.status,
                    entrypoint: ep,
                },
            });
        }
        if (page.length < PAGE_SIZE) return out;
    }
}

function windowQuery(windowStartIso: string, windowEndIso: string): string {
    return `timestamp.ge=${encodeURIComponent(windowStartIso)}&timestamp.lt=${encodeURIComponent(windowEndIso)}`;
}

export async function fetchCandidateChainTransfers(
    candidatePairs: ReadonlySet<string>,
    windowStartIso: string,
    windowEndIso: string,
    stateLevel: number | null,
): Promise<CupChainTransfer[]> {
    const wallets = [...new Set([...candidatePairs].flatMap((pair) => pair.split("|")))].filter(
        Boolean,
    );
    const chunks = chunkArray(wallets, CHUNK_SIZE);
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    const rangeQ = `${windowQuery(windowStartIso, windowEndIso)}${levelQ}`;
    const out: CupChainTransfer[] = [];
    for (const senders of chunks) {
        for (const targets of chunks) {
            // Every transfer between two field wallets is evidence; the core groups them.
            const found = await fetchPlainTransfers(senders, targets, rangeQ);
            out.push(...found.map((f) => f.row));
        }
    }
    return out;
}

const networkFees = (tx: TzktTxRow | undefined) =>
    (tx?.bakerFee ?? 0) + (tx?.storageFee ?? 0) + (tx?.allocationFee ?? 0);

/** What every counted kind takes from the operation content that emitted its event. */
function callFields(tx: TzktTxRow, contentIndexMap: ReadonlyMap<number, number>) {
    return {
        opHash: tx.hash,
        opId: tx.id,
        contentIndex: contentIndexMap.get(tx.id) ?? 0,
        timestamp: tx.timestamp,
        level: tx.level,
        status: tx.status,
    };
}

/** The operation content behind an event. An event TzKT lists without one is a read to repeat. */
function callOf(ev: TzktEventRow, txMap: ReadonlyMap<number, TzktTxRow>): TzktTxRow {
    const tx = typeof ev.transactionId === "number" ? txMap.get(ev.transactionId) : undefined;
    if (!tx) throw new StoreUnavailableError(`TzKT sent event ${ev.id} without its operation`);
    return tx;
}

/** The Cup's reading of `mint` events: the price paid plus their own call's network fees. */
async function mintTransactions(
    events: readonly TzktEventRow[],
): Promise<LedgerRow<CupRawTransaction>[]> {
    const txMap = await fetchTransactionsByIds(events.flatMap((ev) => ev.transactionId ?? []));
    const contentIndexMap = await fetchContentIndexByTxId(txMap);
    return events.map((ev) => {
        const tx = callOf(ev, txMap);
        return {
            id: ev.id,
            row: {
                wallet:
                    typeof ev.payload?.buyer === "string"
                        ? ev.payload.buyer
                        : (tx.sender?.address ?? ""),
                generator: ev.contract?.address ?? "",
                tokenId: String(ev.payload?.token_id ?? ""),
                kind: "mint",
                amountMutez: String(ev.payload?.paid ?? tx.amount ?? 0),
                feesMutez: networkFees(tx),
                ...callFields(tx, contentIndexMap),
            },
        };
    });
}

/**
 * The Cup's reading of `sale` events. A listing bought carries its own call's
 * network fees; an accepted offer carries those paid when the offer was placed.
 */
async function saleTransactions(
    events: readonly TzktEventRow[],
): Promise<LedgerRow<CupRawTransaction>[]> {
    const has = (value: unknown) => value !== undefined && value !== null;
    const sales = events.filter((ev) => has(ev.payload?.offer_id) || has(ev.payload?.listing_id));
    const offers = await runPool(sales, (ev) =>
        has(ev.payload?.offer_id)
            ? fetchOfferEvent(ev.contract?.address ?? "", String(ev.payload?.offer_id))
            : Promise.resolve(null),
    );
    const txMap = await fetchTransactionsByIds(
        [...sales, ...offers].flatMap((ev) => ev?.transactionId ?? []),
    );
    const contentIndexMap = await fetchContentIndexByTxId(txMap);
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    return sales.map((ev, i) => {
        const tx = callOf(ev, txMap);
        const accepted = has(ev.payload?.offer_id);
        const offer = offers[i];
        const offerTx = offer ? callOf(offer, txMap) : undefined;
        return {
            id: ev.id,
            row: {
                wallet: text(ev.payload?.buyer),
                generator: text(ev.payload?.collection),
                tokenId: String(ev.payload?.token_id ?? ""),
                kind: accepted ? "offer" : "buy",
                amountMutez: String(ev.payload?.price ?? 0),
                feesMutez: networkFees(accepted ? offerTx : tx),
                ...callFields(tx, contentIndexMap),
                seller: text(ev.payload?.seller),
                ...(offerTx ? { offerOpHash: offerTx.hash } : {}),
                marketplace: ev.contract?.address ?? "",
            },
        };
    });
}

/** One token's mint, for a count that was made before it landed. Null until TzKT has it. */
export async function fetchMintTransaction(
    generator: string,
    tokenId: string,
): Promise<CupRawTransaction | null> {
    const events = await fetchPaginatedEvents(
        `contract=${generator}&tag=mint&payload.token_id=${tokenId}`,
    );
    const [mint] = await mintTransactions(events);
    return mint?.row ?? null;
}

/** The chain as the ledger reads it, one stretch of blocks of one event at a time. */
export function cupChain(windowStartIso: string): CupLedgerSource {
    const windowEndIso = eventWindowEndIso(windowStartIso);
    const range = (afterLevel: number | null, toLevel: number) =>
        `${windowQuery(windowStartIso, windowEndIso)}${afterLevel === null ? "" : `&level.gt=${afterLevel}`}&level.le=${toLevel}`;
    return {
        finalizedLevel: fetchFinalizedLevel,

        async mints(generators, afterLevel, toLevel, saved) {
            const events = await fetchPaginatedEvents(
                `contract.in=${generators.join(",")}&tag=mint&${range(afterLevel, toLevel)}`,
            );
            return mintTransactions(events.filter((ev) => !saved.has(ev.id)));
        },

        async sales(marketplaces, afterLevel, toLevel, saved) {
            const events = await fetchPaginatedEvents(
                `contract.in=${marketplaces.join(",")}&tag=sale&${range(afterLevel, toLevel)}`,
            );
            return saleTransactions(events.filter((ev) => !saved.has(ev.id)));
        },

        transfers: (senders, targets, afterLevel, toLevel) =>
            fetchPlainTransfers(senders, targets, range(afterLevel, toLevel)),

        async calledBesidesMint(generators, afterLevel, toLevel) {
            const called = new Set<string>();
            for (let offset = 0; ; offset += PAGE_SIZE) {
                const page = await cupRead<TzktTxRow[]>(
                    `/v1/operations/transactions?target.in=${generators.join(",")}&status=applied&level.gt=${afterLevel}&level.le=${toLevel}&limit=${PAGE_SIZE}&offset=${offset}&select=id,target,parameter`,
                );
                for (const tx of page) {
                    if (tx.target?.address && tx.parameter?.entrypoint !== "mint") {
                        called.add(tx.target.address);
                    }
                }
                if (page.length < PAGE_SIZE) return [...called];
            }
        },

        admins: (generator, toLevel) =>
            fetchWindowAdmins(generator, windowStartIso, windowEndIso, toLevel),
    };
}

/** The live count: the event's entries and marketplaces, over everything the ledger holds. */
export async function computeLiveCollectorsCup(options: {
    readonly windowStartIso: string;
    readonly consoleInputs: CupConsoleInputs;
}): Promise<CupCountResult> {
    const [entrySnap, marketplaces] = await Promise.all([
        fetchGenuaryEntries(),
        lineage().then(
            (l) => l.marketplaces.map((m) => m.address),
            () => [],
        ),
    ]);
    if (entrySnap.partial) {
        throw new StoreUnavailableError("The entry list came back without every factory.");
    }
    return countFromLedger(cupChain(options.windowStartIso), {
        ...options,
        generators: [
            ...entrySnap.entries.map(({ address, name, creators }) => ({
                address,
                name,
                creators,
            })),
            ...entrySnap.excluded.map(({ address }) => ({
                address,
                name: address,
                creators: [],
                blocklisted: true,
            })),
        ],
        marketplaces: [...marketplaces, CONTRACTS.marketplace].filter(Boolean),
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
                          keepAlive: finishAfterResponse,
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
