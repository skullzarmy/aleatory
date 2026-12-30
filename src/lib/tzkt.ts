/** TzKT client. Everything the site shows comes through here. */
import RateKeeper from "rate-keeper";
import { tzktApi } from "./config";
import {
    creatorsOf,
    DOCUMENTS_AT_ONCE,
    readDocuments,
    type TzktGet,
} from "./genuary-entry-read.mjs";
import { bytesToString } from "@/utils/ipfs";
import { cleanTags } from "@provider/metadata";

export interface TzktContract {
    address: string;
    alias?: string;
    creator?: { address: string };
    firstActivityTime?: string;
    lastActivityTime?: string;
    tokensCount?: number;
}

export interface TzktContractWithStorage extends TzktContract {
    storage?: {
        sale?: { paused?: unknown; price?: unknown; edition_size?: unknown };
        art?: { code_sealed?: unknown };
        collab?: { confirmed?: unknown };
        administrator?: unknown;
    };
}

export interface TzktToken {
    id: number;
    contract: { address: string; alias?: string };
    tokenId: string;
    firstMinter?: { address: string };
    firstTime?: string;
    lastTime?: string;
    totalSupply?: string;
    metadata?: TokenMetadata;
}

/** TZIP-21 shaped, as TzKT resolves it from the token's metadata document. */
export interface TokenMetadata {
    name?: string;
    description?: string;
    artifactUri?: string;
    displayUri?: string;
    thumbnailUri?: string;
    creators?: string[];
    attributes?: { name: string; value: string }[];
    royalties?: { decimals: number; shares: Record<string, number> };
    /** Aleatory's own keys, per docs/params.md §4. */
    aleaParams?: string;
    aleaCodeHash?: string;
    /** The provider contract whose agent published this piece. */
    aleaProvider?: string;
}

/** Tezos address shape. Route params reach path building, so they are checked. */
const ADDRESS = /^(tz[123]|KT1)[A-Za-z0-9]{33}$/;

export function isAddress(a: string): boolean {
    return ADDRESS.test(a);
}

function requireAddress(a: string): string {
    if (!ADDRESS.test(a)) throw new Error("not an address");
    return a;
}

/**
 * Sized for a serverless invocation: two attempts at three seconds, plus the
 * pause between them, is about six. A healthy answer arrives well under a
 * second. Without a deadline a slow indexer holds the socket until the platform
 * gives up on the whole render, which is a 500 instead of a missing number.
 *
 * This bounds one read. Several in sequence can still outlast an invocation, so
 * the reads that matter sit behind `Promise.all` or a `catch` that degrades to
 * empty.
 */
export const INDEXER_TIMEOUT_MS = 6_000;
const INDEXER_ATTEMPTS = 5;
const INDEXER_INTERVAL_MS = 100;
const INDEXER_QUEUE_ID = 301;

/**
 * Shared queue pacing TzKT reads within one runtime instance at 10 req/s.
 * The abort timer starts at dispatch so queued calls do not expire while waiting.
 */
const pacedIndexerFetch = RateKeeper(
    (url: string, init: RequestInit) =>
        globalThis.fetch(url, {
            ...init,
            signal: AbortSignal.timeout(INDEXER_TIMEOUT_MS),
        }),
    INDEXER_INTERVAL_MS,
    { id: INDEXER_QUEUE_ID },
);

function parseRetryAfterMs(header: string | null): number | null {
    if (!header) return null;
    const sec = Number(header);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 5_000);
    const at = Date.parse(header);
    if (Number.isFinite(at)) {
        const delta = at - Date.now();
        if (delta > 0) return Math.min(delta, 5_000);
    }
    return null;
}

/** Answers worth asking again about. Anything else is the indexer's real answer. */
const TRANSIENT = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * One read from the indexer, with a deadline and retries. A 404 is an
 * answer and comes straight back.
 *
 * The pause is jittered, because the failures worth retrying are the ones every
 * page hits at once, and a fixed pause turns one outage into a second one made
 * of our own reconnecting pages.
 */
export async function indexerFetch(url: string, init: RequestInit = {}): Promise<Response> {
    let last: unknown;
    let retryAfterMs: number | null = null;

    for (let attempt = 1; attempt <= INDEXER_ATTEMPTS; attempt++) {
        if (attempt > 1) {
            const base = 200 * 2 ** (attempt - 2);
            const delay = retryAfterMs ?? base + Math.random() * base;
            retryAfterMs = null;
            await new Promise((r) => setTimeout(r, delay));
        }
        try {
            const res = await pacedIndexerFetch(url, init);
            if (!TRANSIENT.has(res.status)) return res;
            if (res.status === 429) {
                retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
            }
            last = new Error(`TzKT ${res.status}`);
        } catch (e) {
            last = e;
        }
    }

    throw last instanceof Error ? last : new Error("TzKT did not answer");
}

/**
 * One path's answer. Null when TzKT answers that there is nothing there, and
 * throws when it does not answer.
 */
export const indexerJson: TzktGet = async <T>(path: string) => {
    const res = await indexerFetch(`${tzktApi()}${path}`, { cache: "no-store" });
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) throw new Error(`TzKT ${res.status} on ${path.split("?")[0]}`);
    return (await res.json()) as T;
};

/**
 * In-memory fallback cache for indexer responses.
 *
 * When an indexer query fails or times out after all retries, the last successful
 * response is served rather than failing the whole page render.
 */
const queryCache = new Map<string, { data: unknown; timestamp: number }>();
const MAX_CACHE_ENTRIES = 500;

async function getLive<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    const url = new URL(`${tzktApi()}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const cacheKey = url.toString();

    const res = await indexerFetch(cacheKey, { cache: "no-store" });
    if (!res.ok) {
        throw new Error(`TzKT ${res.status} on ${path}`);
    }
    // TzKT's answer for a single entity that does not exist is 204 and no body.
    if (res.status === 204) return null as T;
    const data = (await res.json()) as T;
    if (queryCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = queryCache.keys().next().value;
        if (oldestKey) queryCache.delete(oldestKey);
    }
    queryCache.set(cacheKey, { data, timestamp: Date.now() });
    return data;
}

/**
 * Every read here asks about chain state. Queries fetch live from the indexer,
 * updating the in-memory cache on success, and fall back to the last clean answer
 * if the indexer is temporarily unreachable.
 */
async function get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    try {
        return await getLive<T>(path, params);
    } catch (err) {
        const url = new URL(`${tzktApi()}${path}`);
        for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
        const cached = queryCache.get(url.toString());
        if (cached) {
            return cached.data as T;
        }
        throw err;
    }
}

const ROWS_PAGE_SIZE = 1000;

/** Every row a query has, a page at a time. */
async function getAll<T>(path: string, params: Record<string, string | number>): Promise<T[]> {
    const out: T[] = [];
    for (;;) {
        const page = await get<T[]>(path, { ...params, limit: ROWS_PAGE_SIZE, offset: out.length });
        out.push(...page);
        if (page.length < ROWS_PAGE_SIZE) return out;
    }
}

const GENERATORS_PAGE_SIZE = 200;

/**
 * Every generator a factory has originated, paged with offset so factories with
 * more than 200 generators are never truncated. Storage is omitted so scanning
 * stays lightweight.
 */
export async function fetchGenerators(factory: string): Promise<TzktContract[]> {
    if (!factory) return [];
    const out: TzktContract[] = [];
    for (let offset = 0; ; offset += GENERATORS_PAGE_SIZE) {
        const page = await get<TzktContract[]>("/v1/contracts", {
            creator: factory,
            "sort.desc": "firstActivityTime",
            limit: GENERATORS_PAGE_SIZE,
            offset,
            select: "address,alias,firstActivityTime,lastActivityTime,tokensCount",
        });
        out.push(...page);
        if (page.length < GENERATORS_PAGE_SIZE) return out;
    }
}

/**
 * Every generator a factory has originated, including storage, paged with offset.
 * Used by `fetchAllGenerators` so a cold catalog build does not fan out hundreds
 * of per-contract storage reads into TzKT rate limits.
 */
export async function fetchGeneratorsWithStorage(
    factory: string,
): Promise<TzktContractWithStorage[]> {
    if (!factory) return [];
    const out: TzktContractWithStorage[] = [];
    for (let offset = 0; ; offset += GENERATORS_PAGE_SIZE) {
        const page = await get<TzktContractWithStorage[]>("/v1/contracts", {
            creator: factory,
            "sort.desc": "firstActivityTime",
            limit: GENERATORS_PAGE_SIZE,
            offset,
            includeStorage: "true",
        });
        out.push(...page);
        if (page.length < GENERATORS_PAGE_SIZE) return out;
    }
}

/**
 * Addresses one request names. A request line has room for about two hundred,
 * and past that the indexer refuses the whole request.
 */
const CONTRACTS_IN_BATCH = 100;

/** `read` over a list of addresses of any length, as many to a request as one takes. */
async function inBatches<T>(
    addresses: readonly string[],
    read: (batch: string[]) => Promise<T>,
    size = CONTRACTS_IN_BATCH,
): Promise<T[]> {
    const batches: string[][] = [];
    for (let i = 0; i < addresses.length; i += size) batches.push(addresses.slice(i, i + size));
    return Promise.all(batches.map(read));
}

/** A known set of generators, by address. */
export async function fetchContractsByAddress(addresses: string[]): Promise<TzktContract[]> {
    const pages = await inBatches(addresses, (batch) =>
        get<TzktContract[]>("/v1/contracts", {
            "address.in": batch.join(","),
            limit: CONTRACTS_IN_BATCH,
            select: "address,alias,firstActivityTime,lastActivityTime,tokensCount",
        }).catch(() => []),
    );
    return pages.flat();
}

/**
 * The fields of storage at `paths` for many generators, a hundred to a request.
 * TzKT reads a path in bulk only with `includeStorage`, and answers null for one
 * a contract does not have. A generator it did not answer for is left out, and
 * the caller asks for that one by itself.
 */
async function storageFields(
    addresses: readonly string[],
    ...paths: string[]
): Promise<Map<string, unknown[]>> {
    const out = new Map<string, unknown[]>();
    if (addresses.length < 2) return out;
    const names = paths.map((_, i) => `f${i}`);
    const pages = await inBatches(addresses, (batch) =>
        getLive<Record<string, unknown>[]>("/v1/contracts", {
            "address.in": batch.join(","),
            includeStorage: "true",
            limit: CONTRACTS_IN_BATCH,
            select: ["address", ...paths.map((path, i) => `storage.${path} as ${names[i]}`)].join(
                ",",
            ),
        }).catch(() => []),
    );
    for (const row of pages.flat()) {
        if (typeof row.address === "string")
            out.set(
                row.address,
                names.map((n) => row[n] ?? null),
            );
    }
    return out;
}

/**
 * How large each generator's edition is. Zero is an open edition.
 *
 * Off the events, because storage carries the source: `includeStorage=true`
 * over thirteen generators is 266kB against 2kB, and it grows with the size of
 * the artists' code. A bare `select=payload` pulls the source back the same
 * way, so the payload fields are named.
 *
 * `deploy` states the size published with, `set_edition_size` states every
 * reduction after it, and the size only goes down, so the last word wins.
 */
export async function fetchEditionSizes(
    factories: string[],
    generators: string[],
): Promise<Map<string, number>> {
    const sizes = new Map<string, number>();
    if (factories.length === 0) return sizes;

    const [deployed, reduced] = await Promise.all([
        getAll<{ "payload.address"?: string; "payload.edition_size"?: string }>(
            "/v1/contracts/events",
            {
                "contract.in": factories.join(","),
                tag: "deploy",
                "sort.asc": "id",
                select: "payload.address,payload.edition_size",
            },
        ).catch(() => []),
        inBatches(generators, (batch) =>
            getAll<{ contract?: { address?: string }; "payload.edition_size"?: string }>(
                "/v1/contracts/events",
                {
                    "contract.in": batch.join(","),
                    tag: "set_edition_size",
                    "sort.asc": "id",
                    select: "contract,payload.edition_size",
                },
            ).catch(() => []),
        ),
    ]);

    for (const row of deployed) {
        const address = row["payload.address"];
        if (address) sizes.set(address, Number(row["payload.edition_size"] ?? 0));
    }
    // Ascending, so a later reduction overwrites an earlier one.
    for (const row of reduced.flat()) {
        const address = row.contract?.address;
        if (address) sizes.set(address, Number(row["payload.edition_size"] ?? 0));
    }
    return sizes;
}

/**
 * Whether each generator is paused, right now.
 *
 * Not an events read like `fetchEditionSizes` above: `deploy`'s payload never
 * carried `start_paused`, so there is no event bulk-listing the initial state,
 * and a generator that has never been toggled has no `set_paused` event to
 * read either. Read from storage, a hundred generators at a time, then one
 * narrow request each for any that answer missed.
 */
const PAUSED_CONCURRENCY = 8;
const pausedCache = new Map<string, { paused: boolean; at: number }>();
const PAUSED_TTL_MS = 30_000;

export async function fetchPausedStates(generators: string[]): Promise<Map<string, boolean>> {
    const paused = new Map<string, boolean>();
    const now = Date.now();
    const queue: string[] = [];
    for (const address of generators) {
        const cached = pausedCache.get(address);
        if (cached && now - cached.at < PAUSED_TTL_MS) {
            paused.set(address, cached.paused);
        } else {
            queue.push(address);
        }
    }
    if (queue.length === 0) return paused;
    for (const [address, [p]] of await storageFields(queue, "sale.paused")) {
        if (typeof p !== "boolean") continue;
        pausedCache.set(address, { paused: p, at: now });
        paused.set(address, p);
        queue.splice(queue.indexOf(address), 1);
    }

    async function worker() {
        for (;;) {
            const address = queue.shift();
            if (address === undefined) return;
            const p = await narrow<boolean>(
                `/v1/contracts/${address}/storage?path=sale.paused`,
                30,
            );
            if (typeof p === "boolean") {
                pausedCache.set(address, { paused: p, at: Date.now() });
                paused.set(address, p);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(PAUSED_CONCURRENCY, queue.length) }, worker));
    return paused;
}

/**
 * Whether each generator has finished walking its code on chain. Same shape
 * as `fetchPausedStates`.
 */
const sealedCache = new Map<string, { sealed: boolean; at: number }>();
const SEALED_TTL_MS = 60_000;
// Sealing is one-way in the contract, so a sealed generator never unseals.
const SEALED_TRUE_TTL_MS = 24 * 60 * 60_000;

export async function fetchSealedStates(generators: string[]): Promise<Map<string, boolean>> {
    const sealed = new Map<string, boolean>();
    const now = Date.now();
    const queue: string[] = [];
    for (const address of generators) {
        const cached = sealedCache.get(address);
        const ttl = cached?.sealed ? SEALED_TRUE_TTL_MS : SEALED_TTL_MS;
        if (cached && now - cached.at < ttl) {
            sealed.set(address, cached.sealed);
        } else {
            queue.push(address);
        }
    }
    if (queue.length === 0) return sealed;
    for (const [address, [s]] of await storageFields(queue, "art.code_sealed")) {
        if (typeof s !== "boolean") continue;
        sealedCache.set(address, { sealed: s, at: now });
        sealed.set(address, s);
        queue.splice(queue.indexOf(address), 1);
    }

    async function worker() {
        for (;;) {
            const address = queue.shift();
            if (address === undefined) return;
            const s = await narrow<boolean>(
                `/v1/contracts/${address}/storage?path=art.code_sealed`,
                30,
            );
            if (typeof s === "boolean") {
                sealedCache.set(address, { sealed: s, at: Date.now() });
                sealed.set(address, s);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(PAUSED_CONCURRENCY, queue.length) }, worker));
    return sealed;
}

/**
 * Mint prices for each generator, from storage. Same shape as `fetchPausedStates`.
 */
const priceCache = new Map<string, { price: string; at: number }>();
const PRICE_TTL_MS = 60_000;

export async function fetchPrices(generators: string[]): Promise<Map<string, string>> {
    const prices = new Map<string, string>();
    if (generators.length === 0) return prices;
    const now = Date.now();
    const queue: string[] = [];
    for (const address of generators) {
        const cached = priceCache.get(address);
        if (cached && now - cached.at < PRICE_TTL_MS) {
            prices.set(address, cached.price);
        } else {
            queue.push(address);
        }
    }
    if (queue.length === 0) return prices;
    for (const [address, [p]] of await storageFields(queue, "sale.price")) {
        if (typeof p !== "string" && typeof p !== "number") continue;
        priceCache.set(address, { price: String(p), at: now });
        prices.set(address, String(p));
        queue.splice(queue.indexOf(address), 1);
    }

    async function worker() {
        for (;;) {
            const address = queue.shift();
            if (address === undefined) return;
            const p = await narrow<string | number>(
                `/v1/contracts/${address}/storage?path=sale.price`,
                60,
            );
            if (p !== null && p !== undefined) {
                const s = String(p);
                priceCache.set(address, { price: s, at: Date.now() });
                prices.set(address, s);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(PAUSED_CONCURRENCY, queue.length) }, worker));
    return prices;
}

/**
 * Who each generator credits: the collaborators who confirmed, or the one
 * administrator for a generator deployed before collaborations existed.
 *
 * Same shape as `fetchPausedStates`. A narrow request here is cached longer than
 * paused, because confirming a collaboration is rare and toggling sales isn't.
 */
/**
 * One small read, retried, with the answers that mean "nothing there" kept
 * apart from the ones that mean "ask again".
 *
 * These fan out one request per generator, so a catalog page sends dozens at
 * once and an indexer answers some of them with 429. Plain `fetch` has no
 * retry, and every caller here falls back to empty on failure, so a throttled
 * response became a generator with no name and no artist on the page rather
 * than an error anybody could see. `indexerFetch` waits and asks again.
 *
 * A 204 is an answer: the path is not in that contract's storage. It is not
 * retried and it is not an error.
 */
// Shared concurrency gate across all per-generator TzKT callers so parallel
// fanouts do not burst TzKT into 429s.
const NARROW_CONCURRENCY = 4;
let narrowActive = 0;
const narrowWaiters: (() => void)[] = [];

async function withNarrowSlot<T>(fn: () => Promise<T>): Promise<T> {
    if (narrowActive >= NARROW_CONCURRENCY) {
        await new Promise<void>((resolve) => narrowWaiters.push(resolve));
    }
    narrowActive++;
    try {
        return await fn();
    } finally {
        narrowActive--;
        const next = narrowWaiters.shift();
        if (next) next();
    }
}

async function narrow<T>(path: string, revalidate: number): Promise<T | null> {
    return withNarrowSlot(async () => {
        try {
            const res = await indexerFetch(`${tzktApi()}${path}`, { next: { revalidate } });
            if (!res.ok || res.status === 204) return null;
            return (await res.json()) as T;
        } catch {
            return null;
        }
    });
}

/** A generator's creators from its raw storage, or undefined when it has neither field. */
export function creatorsFromStorage(
    collab: { confirmed?: unknown } | null | undefined,
    admin: unknown,
): string[] | undefined {
    const creators = creatorsOf({ confirmed: collab?.confirmed, administrator: admin });
    return creators.length > 0 ? creators : undefined;
}

const ARTIST_CONCURRENCY = 8;
export async function fetchCreators(generators: string[]): Promise<Map<string, string[]>> {
    const creators = new Map<string, string[]>();
    const fields = await storageFields(generators, "collab.confirmed", "administrator");
    for (const [address, [confirmed, admin]] of fields) {
        // Every generator has an administrator, so without one the storage was not read.
        const ordered = admin ? creatorsFromStorage({ confirmed }, admin) : undefined;
        if (ordered) creators.set(address, ordered);
    }
    const queue = generators.filter((address) => !creators.has(address));
    // A path the contract does not have answers 204 with an empty body, and
    // `res.ok` is true for a 204, so `json()` on it throws. That is the normal
    // case here, not an error: every generator deployed before collaborations
    // existed answers this way for `collab`.
    const read = (address: string, path: string) =>
        narrow<unknown>(`/v1/contracts/${address}/storage?path=${path}`, 300);

    async function worker() {
        for (;;) {
            const address = queue.shift();
            if (address === undefined) return;
            // Both, because the order matters as much as the membership: a
            // card has room for one name and alphabetical order makes which
            // one arbitrary.
            const [collab, admin] = await Promise.all([
                read(address, "collab") as Promise<{ confirmed?: unknown } | null>,
                read(address, "administrator") as Promise<unknown>,
            ]);
            const ordered = creatorsFromStorage(collab, admin);
            if (ordered) creators.set(address, ordered);
        }
    }
    await Promise.all(Array.from({ length: Math.min(ARTIST_CONCURRENCY, queue.length) }, worker));
    return creators;
}

/**
 * Every generator one artist deployed. TzKT ignores an unrecognized filter
 * rather than erroring, so a wrong param here reads as success on an
 * unfiltered page. `select` on one field flattens to that field's bare value.
 */
/**
 * Generators that named one address as an artist, whoever deployed them.
 *
 * Read off `payload.creditable` and not `payload.collaborators`: the two are
 * different lists, and an artist who waived their share of the mint has
 * nothing in the share map to be found by.
 *
 * The factory emits both on `deploy` for exactly this. TzKT cannot filter
 * inside a map or a set, so the alternative is reading every collection's
 * storage to answer one wallet's question, and the filtering happens here.
 */
export async function fetchGeneratorsNaming(
    artist: string,
    factories: string[],
): Promise<string[]> {
    if (factories.length === 0 || !isAddress(artist)) return [];
    const out: string[] = [];
    for (let offset = 0; offset < DEPLOYED_CEILING; offset += DEPLOYED_PAGE) {
        const rows = await get<{ "payload.address"?: string; "payload.creditable"?: string[] }[]>(
            "/v1/contracts/events",
            {
                "contract.in": factories.join(","),
                tag: "deploy",
                "sort.desc": "id",
                limit: DEPLOYED_PAGE,
                offset,
                select: "payload.address,payload.creditable",
            },
        ).catch(() => []);
        for (const row of rows) {
            const address = row["payload.address"];
            const creditable = row["payload.creditable"];
            if (address && Array.isArray(creditable) && creditable.includes(artist)) {
                out.push(address);
            }
        }
        if (rows.length < DEPLOYED_PAGE) break;
    }
    return out;
}

const DEPLOYED_PAGE = 200;
const DEPLOYED_CEILING = 2_000;
export async function fetchGeneratorsDeployedBy(
    artist: string,
    factory: string,
): Promise<string[]> {
    if (!factory || !isAddress(artist)) return [];
    const out: string[] = [];
    for (let offset = 0; offset < DEPLOYED_CEILING; offset += DEPLOYED_PAGE) {
        const rows = await get<{ address?: string }[]>("/v1/operations/originations", {
            initiator: requireAddress(artist),
            sender: requireAddress(factory),
            status: "applied",
            "sort.desc": "id",
            limit: DEPLOYED_PAGE,
            offset,
            select: "originatedContract",
        });
        out.push(...rows.map((r) => r?.address).filter((a): a is string => Boolean(a)));
        if (rows.length < DEPLOYED_PAGE) break;
    }
    return out;
}

/** Tokens across a set of generators, newest first. */
export async function fetchRecentTokens(
    generators: string[],
    limit = 48,
    offset = 0,
): Promise<TzktToken[]> {
    return pageOf(generators, { limit, offset }, byNewest, (batch, page) =>
        get<TzktToken[]>("/v1/tokens", {
            "contract.in": batch.join(","),
            "sort.desc": "firstTime",
            ...page,
        }),
    );
}

/** Every token of a set of generators, newest first. */
export async function fetchAllTokens(generators: string[]): Promise<TzktToken[]> {
    const pages = await inBatches(generators, (batch) =>
        getAll<TzktToken>("/v1/tokens", {
            "contract.in": batch.join(","),
            "sort.desc": "firstTime",
        }),
    );
    return pages.length > 1 ? pages.flat().sort(byNewest) : pages.flat();
}

const byNewest = (a: TzktToken, b: TzktToken) =>
    (b.firstTime ?? "").localeCompare(a.firstTime ?? "");

/**
 * One page of rows in `order` across any number of generators. Past one batch,
 * each is asked for everything up to the page's end and the page is cut from
 * the lot, since a row's place in its batch says nothing of its place in all.
 */
async function pageOf<T>(
    generators: string[],
    { limit, offset }: { limit: number; offset: number },
    order: (a: T, b: T) => number,
    read: (batch: string[], page: { limit: number; offset: number }) => Promise<T[]>,
): Promise<T[]> {
    if (generators.length === 0) return [];
    if (generators.length <= CONTRACTS_IN_BATCH) return read(generators, { limit, offset });
    const pages = await inBatches(generators, (batch) =>
        read(batch, { limit: offset + limit, offset: 0 }),
    );
    return pages
        .flat()
        .sort(order)
        .slice(offset, offset + limit);
}

/**
 * Specific tokens, across generators, in one query.
 *
 * `contract.in` and `tokenId.in` filter independently rather than as a set of
 * pairs, so this returns the cross product and the caller keeps only what it
 * asked for. For a page of listings that is one request instead of forty.
 */
export async function fetchTokensIn(
    generators: string[],
    tokenIds: string[],
): Promise<TzktToken[]> {
    if (generators.length === 0 || tokenIds.length === 0) return [];
    const pages = await inBatches(generators, (batch) =>
        get<TzktToken[]>("/v1/tokens", {
            "contract.in": batch.join(","),
            "tokenId.in": tokenIds.join(","),
            limit: Math.min(batch.length * tokenIds.length, 1000),
        }),
    );
    return pages.flat();
}

/**
 * What one account holds, across a set of generators.
 *
 * Balance zero rows are excluded, so a piece someone sold stops appearing the
 * moment the transfer settles rather than lingering as something they own.
 */
export async function fetchTokensHeldBy(
    account: string,
    generators: string[],
    limit = 48,
    offset = 0,
): Promise<TzktToken[]> {
    if (!isAddress(account)) return [];
    const rows = await pageOf<{ token: TzktToken; lastLevel?: number }>(
        generators,
        { limit, offset },
        (a, b) => (b.lastLevel ?? 0) - (a.lastLevel ?? 0),
        (batch, page) =>
            get("/v1/tokens/balances", {
                account: requireAddress(account),
                "token.contract.in": batch.join(","),
                "balance.gt": 0,
                "sort.desc": "lastLevel",
                ...page,
            }),
    );
    return rows.map((r) => r.token).filter(Boolean);
}

/** How many tokens an account holds, same filter as `fetchTokensHeldBy`, without the page cap. */
export async function fetchHeldCount(account: string, generators: string[]): Promise<number> {
    if (!isAddress(account)) return 0;
    const counts = await inBatches(generators, (batch) =>
        get<number>("/v1/tokens/balances/count", {
            account: requireAddress(account),
            "token.contract.in": batch.join(","),
            "balance.gt": 0,
        }),
    );
    return counts.reduce((sum, n) => sum + n, 0);
}

/**
 * Which of a specific set of tokens an account holds, as `generator:tokenId`
 * keys.
 *
 * `fetchTokensHeldBy` filters by generator alone and caps at a page, so a
 * piece somebody offered on can sit outside the window and read as not held.
 * Both sides are filtered here, independently and not as pairs, so the caller's
 * set decides.
 */
export async function fetchHeldAmong(
    account: string,
    pairs: { generator: string; tokenId: string }[],
): Promise<Set<string>> {
    if (pairs.length === 0 || !isAddress(account)) return new Set();

    const wanted = new Set(pairs.map((p) => `${p.generator}:${p.tokenId}`));
    const generators = [...new Set(pairs.map((p) => p.generator))];
    const tokenIds = [...new Set(pairs.map((p) => p.tokenId))];

    const pages = await inBatches(generators, (batch) =>
        get<{ token: TzktToken }[]>("/v1/tokens/balances", {
            account: requireAddress(account),
            "token.contract.in": batch.join(","),
            "token.tokenId.in": tokenIds.join(","),
            "balance.gt": 0,
            limit: Math.min(batch.length * tokenIds.length, 1000),
        }),
    );

    const held = new Set<string>();
    for (const r of pages.flat()) {
        const key = `${r.token?.contract?.address}:${r.token?.tokenId}`;
        if (wanted.has(key)) held.add(key);
    }
    return held;
}

export async function fetchToken(contract: string, tokenId: string): Promise<TzktToken | null> {
    const rows = await get<TzktToken[]>("/v1/tokens", {
        contract: requireAddress(contract),
        tokenId,
        limit: 1,
    });
    return rows[0] ?? null;
}

/**
 * Raw contract storage, for the fields TzKT does not model. Null when there is
 * no such contract; throws when the indexer could not be read.
 */
export async function fetchStorage<T = unknown>(address: string): Promise<T | null> {
    return get<T | null>(`/v1/contracts/${requireAddress(address)}/storage`);
}

/**
 * Raw contract storage read directly from the indexer without falling back to
 * an earlier in-memory answer. Used before asking a wallet to sign.
 */
export async function fetchStorageLive<T = unknown>(address: string): Promise<T | null> {
    return getLive<T | null>(`/v1/contracts/${requireAddress(address)}/storage`);
}

/**
 * Who originated a contract, with its storage, in one read: a page that decides
 * on both has one answer to wait for and one to lose. Null when there is no such
 * contract; throws when the indexer could not be read or answered without them.
 */
export async function fetchOrigin<T = unknown>(
    address: string,
): Promise<{ creator: string; storage: T } | null> {
    const rows = await get<{ creator?: { address?: string }; storage?: T }[]>("/v1/contracts", {
        "address.in": requireAddress(address),
        includeStorage: "true",
        limit: 1,
    });
    const row = rows[0];
    if (!row) return null;
    if (!row.creator?.address || !row.storage) throw new Error(`TzKT sent half of ${address}`);
    return { creator: row.creator.address, storage: row.storage };
}

/** Who originated each contract. Written once at origination, so kept once read. */
const knownCreators = new Map<string, string>();

/**
 * The originator of each address. Throws when the indexer could not be read, and
 * leaves out an address it answers without a creator for.
 */
export async function fetchOriginators(contracts: string[]): Promise<Map<string, string>> {
    const missing = [...new Set(contracts)].filter((a) => isAddress(a) && !knownCreators.has(a));
    for (let i = 0; i < missing.length; i += CONTRACTS_IN_BATCH) {
        const rows = await getLive<TzktContract[]>("/v1/contracts", {
            "address.in": missing.slice(i, i + CONTRACTS_IN_BATCH).join(","),
            limit: CONTRACTS_IN_BATCH,
            select: "address,creator",
        });
        for (const row of rows) {
            if (row.creator?.address) knownCreators.set(row.address, row.creator.address);
        }
    }
    return new Map(
        contracts.flatMap((a) => {
            const creator = knownCreators.get(a);
            return creator ? [[a, creator] as const] : [];
        }),
    );
}

/** Who holds a token now. */
export async function fetchOwner(contract: string, tokenId: string): Promise<string | null> {
    const rows = await get<{ account: { address: string } }[]>("/v1/tokens/balances", {
        "token.contract": contract,
        "token.tokenId": tokenId,
        "balance.gt": 0,
        limit: 1,
    });
    return rows[0]?.account?.address ?? null;
}

/** The operation that created a token. Its hash is the piece's seed. */
export async function fetchMintOperation(
    contract: string,
    tokenId: string,
): Promise<{ hash: string; level: number; timestamp: string; params: string } | null> {
    const rows = await get<{ hash: string; level: number; timestamp: string }[]>(
        "/v1/tokens/transfers",
        {
            "token.contract": contract,
            "token.tokenId": tokenId,
            "from.null": "true",
            limit: 1,
            select: "transactionId,level,timestamp",
        },
    );
    const row = rows[0];
    if (!row) return null;
    // The parameter comes back with the hash, and it holds the collector's
    // chosen values. The piece's metadata holds them too, minutes later, once a
    // provider has rendered and published.
    const ops = await get<{ hash: string; parameter?: { value?: string } }[]>(
        "/v1/operations/transactions",
        {
            id: (row as unknown as { transactionId: number }).transactionId,
            limit: 1,
            select: "hash,parameter",
        },
    );
    const op = ops[0];
    if (!op) return null;

    return {
        hash: op.hash,
        level: row.level,
        timestamp: row.timestamp,
        // Hex bytes on chain. Empty when the generator declares no parameters.
        params: bytesToString(op.parameter?.value ?? ""),
    };
}

/**
 * A generator's own name and description, from the `content` key of its
 * metadata big_map.
 *
 * TzKT resolves TZIP-16 documents into a `metadata` field on its own schedule,
 * it is null on this network today, and it cannot be asked for in a `select`,
 * so waiting for it leaves every generator showing as a KT1 address. The
 * big_map is the same request count and never lags.
 */
export interface GeneratorMeta {
    name?: string;
    description?: string;
    /** The cover the artist picked at deploy. What to show before any piece renders. */
    displayUri?: string;
    thumbnailUri?: string;
    /** Standard TZIP-21 tags, as declared in `content`. */
    tags?: string[];
}

/**
 * One generator's document, for `fetchGeneratorMetas` when a batch left it out.
 * Throws when the indexer did not answer.
 */
async function readGeneratorMetaStrict(address: string): Promise<GeneratorMeta> {
    const res = await withNarrowSlot(() =>
        indexerFetch(`${tzktApi()}/v1/contracts/${address}/bigmaps/metadata/keys/content`, {
            next: { revalidate: 300 },
        }),
    );
    if (res.status === 204 || res.status === 404) return {};
    if (!res.ok) throw new Error(`TzKT meta ${res.status} for ${address}`);
    const row = (await res.json()) as { value?: string } | null;
    return row?.value ? metaFrom(row.value) : {};
}

function metaFrom(hex: string): GeneratorMeta {
    try {
        const doc = JSON.parse(bytesToString(hex)) as Record<string, unknown>;
        return {
            name: doc.name as string | undefined,
            description: doc.description as string | undefined,
            displayUri: doc.displayUri as string | undefined,
            thumbnailUri: doc.thumbnailUri as string | undefined,
            tags: cleanTags(doc.tags as string[] | undefined),
        };
    } catch {
        return {};
    }
}

const metaCache = new Map<string, { meta: GeneratorMeta; at: number }>();
const META_TTL_MS = 300_000;

/**
 * `fetchGeneratorMeta` across many generators, many to a request, then one at a
 * time for any that answer missed. One nobody could read is left out.
 */
export async function fetchGeneratorMetas(
    addresses: string[],
): Promise<Map<string, GeneratorMeta>> {
    const out = new Map<string, GeneratorMeta>();
    const now = Date.now();
    const missing = addresses.filter((address) => {
        const cached = metaCache.get(address);
        if (!cached || now - cached.at >= META_TTL_MS) return true;
        out.set(address, cached.meta);
        return false;
    });
    const keep = (address: string, meta: GeneratorMeta) => {
        metaCache.set(address, { meta, at: now });
        out.set(address, meta);
    };
    if (missing.length > 1) {
        await inBatches(
            missing,
            async (batch) => {
                const found = await readDocuments(indexerJson, batch).catch(() => []);
                for (const [address, hex] of found) keep(address, metaFrom(hex));
            },
            DOCUMENTS_AT_ONCE,
        );
    }
    const queue = missing.filter((address) => !out.has(address));
    async function worker() {
        for (;;) {
            const address = queue.shift();
            if (address === undefined) return;
            try {
                keep(address, await readGeneratorMetaStrict(address));
            } catch {
                // Leave failed addresses absent so callers can fall back or
                // avoid caching an incomplete catalog over a good one.
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(META_CONCURRENCY, queue.length) }, worker));
    return out;
}

const META_CONCURRENCY = 24;

export async function fetchGeneratorMeta(address: string): Promise<GeneratorMeta> {
    const doc = await fetchRawContent(address);
    if (!doc) return {};
    return {
        name: doc.name as string | undefined,
        description: doc.description as string | undefined,
        displayUri: doc.displayUri as string | undefined,
        thumbnailUri: doc.thumbnailUri as string | undefined,
        tags: cleanTags(doc.tags as string[] | undefined),
    };
}

/**
 * The `content` document exactly as stored, for anything that needs to read
 * a field this app has no typed model for and write the whole thing back
 * with only that field changed.
 */
export async function fetchRawContent(address: string): Promise<Record<string, unknown> | null> {
    return rawContentFrom(await narrow<{ value?: string }>(contentPath(address), 300));
}

/**
 * The same document past every cache, for patching and writing back. Throws
 * when it cannot be read: a write has to start from what is on chain.
 */
export async function fetchRawContentLive(address: string): Promise<Record<string, unknown>> {
    const doc = rawContentFrom(
        await getLive<{ value?: string } | null>(contentPath(address)).catch(() => null),
    );
    if (!doc)
        throw new Error("This generator's metadata could not be read. Try again in a moment.");
    return doc;
}

const contentPath = (address: string) => `/v1/contracts/${address}/bigmaps/metadata/keys/content`;

function rawContentFrom(row: { value?: string } | null): Record<string, unknown> | null {
    if (!row?.value) return null;
    try {
        return JSON.parse(bytesToString(row.value)) as Record<string, unknown>;
    } catch {
        return null;
    }
}

/**
 * Whether a contract has a given entrypoint, from TzKT's own indexed schema
 * rather than an RPC round-trip. A factory redeploy leaves older generators
 * on a template that may not have one a newer template added.
 */
export async function hasEntrypoint(address: string, name: string): Promise<boolean> {
    const rows = await fetch(`${tzktApi()}/v1/contracts/${address}/entrypoints`, {
        next: { revalidate: 3600 },
    })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    return Array.isArray(rows) && rows.some((e: { name?: string }) => e?.name === name);
}

export class OpRevertedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "OpRevertedError";
    }
}

/**
 * Which token an operation minted. A collector signs and gets a hash back; the
 * contract decides the token id.
 *
 * This TzKT instance ignores `?hash=` on transactions and answers with an
 * unfiltered page of whatever is recent, which reads as success and hands back
 * somebody else's operation. So the query is by recipient and the hash is
 * checked afterwards. No match means the operation is not indexed yet, which is
 * normal for the first second or two.
 */
export async function fetchMintedTokenId(
    contract: string,
    buyer: string,
    hash: string,
): Promise<string | null> {
    if (!isAddress(contract) || !isAddress(buyer)) return null;
    const rows = await getLive<{ "token.tokenId": string; transactionId: number }[]>(
        "/v1/tokens/transfers",
        {
            "token.contract": requireAddress(contract),
            to: requireAddress(buyer),
            "from.null": "true",
            "sort.desc": "id",
            // A few, not one: two mints in the same block by the same buyer
            // would otherwise resolve to whichever the indexer ordered last.
            limit: 8,
            select: "token.tokenId,transactionId",
        },
    );
    if (rows.length > 0) {
        const ops = await getLive<{ id: number; hash: string }[]>("/v1/operations/transactions", {
            "id.in": rows.map((r) => r.transactionId).join(","),
            limit: rows.length,
            select: "id,hash",
        });
        const hashById = new Map(ops.map((o) => [o.id, o.hash]));
        const match = rows.find((r) => hashById.get(r.transactionId) === hash);
        if (match) return match["token.tokenId"];
    }

    // Two collectors racing for the last edition can both pass pre-apply
    // simulation against the previous block and both inject; the second reverts
    // inside the block and never produces a token transfer.
    const recent = await getLive<
        { hash: string; status: string; errors?: { with?: { string?: string } }[] }[]
    >("/v1/operations/transactions", {
        sender: requireAddress(buyer),
        target: requireAddress(contract),
        "sort.desc": "id",
        limit: 8,
        select: "hash,status,errors",
    }).catch(() => []);

    const landed = recent.find((o) => o.hash === hash);
    if (landed && landed.status !== "applied") {
        const reason = landed.errors?.map((e) => e.with?.string).find(Boolean);
        if (reason === "SOLD_OUT") {
            throw new OpRevertedError("Sold out before your operation landed.");
        }
        if (reason === "PAUSED") {
            throw new OpRevertedError("Sales were paused before your operation landed.");
        }
        if (reason === "WRONG_PRICE") {
            throw new OpRevertedError("The price changed before your operation landed.");
        }
        throw new OpRevertedError(
            reason
                ? `Your operation was reverted on chain (${reason}).`
                : "Your operation was reverted on chain.",
        );
    }

    return null;
}

/**
 * A token's metadata document, from `token_info[""]` in the generator's own
 * big_map. One call covers a whole generator.
 *
 * TzKT resolves `ipfs://` metadata into its `metadata` field on its own
 * schedule, and on some networks not at all, so waiting for it shows a piece
 * that is finished on chain as unrendered.
 */
export async function fetchTokenUris(generator: string): Promise<Map<string, string>> {
    const rows = await get<{ key: string; value: { token_info: Record<string, string> } }[]>(
        `/v1/contracts/${requireAddress(generator)}/bigmaps/token_metadata/keys`,
        { active: "true", limit: 400 },
    ).catch(() => []);

    const out = new Map<string, string>();
    for (const r of rows) {
        const hex = r.value?.token_info?.[""];
        if (!hex) continue;
        const uri = hexToUtf8(hex);
        if (uri) out.set(String(r.key), uri);
    }
    return out;
}

function hexToUtf8(hex: string): string {
    const clean = hex.replace(/^0x/, "");
    if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return "";
    const bytes = clean.match(/.{2}/g) ?? [];
    return new TextDecoder().decode(new Uint8Array(bytes.map((b) => parseInt(b, 16))));
}
