/**
 * The render provider. Finds pieces waiting for their metadata, renders them,
 * pins them and publishes. Everything privileged lives here: the pinning key,
 * the agent key that signs, and the work queue. The render worker holds none of
 * it.
 *
 * Work arrives two ways, and the chain is the one that counts:
 *
 *   1. The cron, every five minutes, which survives our own UI being down.
 *   2. A ping from the mint UI carrying a shared secret, which turns a polling
 *      interval into a couple of seconds.
 *
 * A candidate generator is checked against its own storage before anything it
 * asserts is used. An event payload is written by the contract that emits it,
 * so it is a hint about where to look and not evidence.
 */
import { createHash } from "node:crypto";
import { TezosToolkit } from "@taquito/taquito";
import { InMemorySigner } from "@taquito/signer";
import RateKeeper from "rate-keeper";

const TZKT = process.env.TZKT_API || "https://api.shadownet.tzkt.io";
export const RPC = process.env.TEZOS_RPC || "https://rpc.tzkt.io/shadownet";
const PROVIDER_ADDRESS = process.env.ALEA_PROVIDER_ADDRESS || "";
const AGENT_SK = process.env.ALEA_AGENT_SK || "";
import { render as renderPiece, renderConfigFromEnv, type RenderResult } from "./render.mts";
import { buildPieceDocument, cleanTags } from "./metadata";
import { feeFor } from "./fees";
import { agentTurns } from "./turns.mts";
import { parseLibraries, resolveLibraries, type DeclaredLibrary } from "./libraries.mts";
import { decodeParams, type ParamSpec, type ParamValues } from "../src/lib/params";
import { MAX_GENERATOR_BYTES } from "../src/lib/plan";
import type { Network } from "../src/lib/config";
const PINATA_JWT = process.env.PINATA_JWT || "";

const KT1 = /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/;

/**
 * `code`, `code_encoding` and `code_hash` are immutable once sealed (see
 * docs/architecture.md), so a decode or hash failure here is not a bad pass:
 * the same bytes will fail the same way forever. Distinct from a network or
 * gateway error, which is worth retrying.
 */
export class UnrenderableCodeError extends Error {}

export class TzktRateLimitError extends Error {
    readonly status = 429;
}

function addressList(value: string | undefined): string[] {
    return (value || "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => KT1.test(s));
}

/** Overrides the router, for testing against a factory it does not list. */
const FACTORY_OVERRIDE = addressList(
    process.env.ALEA_FACTORIES || process.env.ALEA_FACTORY_ADDRESS,
);

const ROUTER = (
    process.env.ALEA_ROUTER_ADDRESS ||
    process.env.NEXT_PUBLIC_ROUTER_ADDRESS ||
    ""
).trim();

let factoryCache: { at: number; addresses: string[] } | null = null;

/**
 * Factories whose generators this provider will look at.
 *
 * From the router, which holds the current factory and every retired one, so a
 * generator deployed by an old factory keeps being served. An environment list
 * written before a later factory existed serves that one alone and ignores the
 * rest in silence.
 *
 * This only decides where to look. Storage is the authority, and a generator
 * is served because its own storage names this provider.
 */
export async function generatorsFactories(): Promise<string[]> {
    if (FACTORY_OVERRIDE.length > 0) return FACTORY_OVERRIDE;
    return await routerFactories();
}

/** What the router lists, whatever the environment overrides it with. */
export async function routerFactories(): Promise<string[]> {
    if (!ROUTER) return [];

    // Rarely changes, and a scan every fifteen seconds should not re-read it.
    if (factoryCache && Date.now() - factoryCache.at < 300_000) {
        return factoryCache.addresses;
    }

    const storage = await tzkt<{ factories?: string[] }>(`/v1/contracts/${ROUTER}/storage`).catch(
        () => null,
    );

    // Deduplicated: the router prepends, so re-registering a factory leaves it
    // in the list twice and it would be scanned twice.
    const addresses = [...new Set(addressList((storage?.factories ?? []).join(",")))];
    if (addresses.length > 0) factoryCache = { at: Date.now(), addresses };
    return addresses;
}

/**
 * What an override hides. A factory-deployed generator names its provider in
 * initial storage and never emits `set_provider`, so the event scan below
 * cannot find it either: an override is the only thing deciding.
 */
export async function factoriesIgnored(): Promise<string[]> {
    if (FACTORY_OVERRIDE.length === 0) return [];
    const listed = await routerFactories();
    return listed.filter((f) => !FACTORY_OVERRIDE.includes(f));
}
const IPFS_GATEWAY = (process.env.ALEA_IPFS_GATEWAY || "https://ipfs.fileship.xyz").replace(
    /\/+$/,
    "",
);

/**
 * Generators this provider declines to render for. One operator saying no; the
 * generator keeps working and another provider can pick it up.
 */
const BLOCKED_GENERATORS = new Set(
    // The old name is still read: an operator who set it chose to decline those
    // contracts, and dropping it would quietly start rendering for them again.
    (process.env.ALEA_BLOCKED_GENERATORS || process.env.ALEA_BLOCKED_COLLECTIONS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
);

/** How many pieces one pass will take on before looking again. */
export const BATCH = 10;

const FETCH_TIMEOUT_MS = 15_000;

const ADDRESS = /^(tz[123]|KT1)[A-Za-z0-9]{33}$/;
const CID = /^[A-Za-z0-9]{46,64}$/;

export interface PendingPiece {
    generator: string;
    tokenId: string;
    /** The buy operation hash. This is the seed. */
    seed: string;
    params: string;
    /** The generator source, out of contract storage. */
    code: string;
    codeUri: string;
    /** `identity` or `gzip`, straight off storage, so a reader can decode it. */
    codeEncoding: string;
    /** Libraries the generator says its source expects to be loaded. */
    libraries: DeclaredLibrary[];
    /** Who the document credits: the collaborators who confirmed. */
    creators: string[];
    /** For the document. A piece is "<generator> #<n>", never a bare number. */
    generatorName: string;
    description: string;
    /** From the generator's content blob, already trimmed/deduped/capped. */
    tags: string[];
    /** Address to basis points, straight from the generator's storage. */
    royalties: Record<string, number>;
    codeHash: string;
    /** The generator's declared mint-time parameters, empty when it declares none. */
    paramsSchema: ParamSpec[];
    /** `aleatory:nameTrait`, if the generator opted into a feature-derived name. */
    nameTrait?: string;
}

const TZKT_INTERVAL_MS = 250;
const TZKT_QUEUE_ID = 101;
const TZKT_ATTEMPTS = 5;
const TZKT_RETRY_CAP_MS = 15_000;
const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const CONTRACTS_BATCH = 100;

/**
 * Shared queue pacing every TzKT read in this process at 4 req/s. The abort
 * timer starts at dispatch so queued calls do not expire while waiting.
 */
const pacedTzktFetch = RateKeeper(
    (url: string) => globalThis.fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }),
    TZKT_INTERVAL_MS,
    { id: TZKT_QUEUE_ID },
);

function retryAfterMs(header: string | null): number | null {
    if (!header) return null;
    const sec = Number(header);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, TZKT_RETRY_CAP_MS);
    const at = Date.parse(header);
    if (Number.isFinite(at)) {
        const delta = at - Date.now();
        if (delta > 0) return Math.min(delta, TZKT_RETRY_CAP_MS);
    }
    return null;
}

async function tzkt<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    const url = new URL(`${TZKT}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const href = url.toString();

    let last: unknown;
    let waitMs: number | null = null;

    for (let attempt = 1; attempt <= TZKT_ATTEMPTS; attempt++) {
        if (attempt > 1) {
            const base = 500 * 2 ** (attempt - 2);
            const delay = waitMs ?? base + Math.random() * base;
            waitMs = null;
            await new Promise((r) => setTimeout(r, delay));
        }

        let res: Response;
        try {
            res = await pacedTzktFetch(href);
        } catch (e) {
            last = e;
            continue;
        }

        // TzKT answers 204 with an empty body for an absent bigmap key.
        if (res.status === 204) return null as T;
        if (res.ok) return (await res.json()) as T;
        if (res.status === 429) {
            waitMs = retryAfterMs(res.headers.get("retry-after"));
            last = new TzktRateLimitError(`TzKT 429 ${path}`);
            continue;
        }
        if (TRANSIENT_STATUS.has(res.status)) {
            last = new Error(`TzKT ${res.status} ${path}`);
            continue;
        }
        throw new Error(`TzKT ${res.status} ${path}`);
    }

    throw last instanceof Error ? last : new Error(`TzKT failed ${path}`);
}

function requireAddress(a: string, what: string): string {
    if (!ADDRESS.test(a)) throw new Error(`${what} is not an address`);
    return a;
}

function hexToUtf8(hex: string): string {
    const clean = hex.replace(/^0x/, "");
    if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
        throw new Error("not hex");
    }
    const bytes = clean.match(/.{2}/g) || [];
    return new TextDecoder().decode(new Uint8Array(bytes.map((b) => parseInt(b, 16))));
}

interface GeneratorStorage {
    administrator: string;
    art: {
        code: string;
        code_encoding: string;
        code_uri: string;
        code_sealed: boolean;
        code_hash: string;
        pending_metadata: string;
        /** Address to basis points. Published in the document, per TZIP-21. */
        royalties: Record<string, string | number>;
    };
    /** Absent on a generator deployed before collaborations existed. */
    collab?: {
        shares: Record<string, string | number>;
        /** Who may claim credit. Everyone else in `shares` is a cut. */
        creditable: string[];
        confirmed: string[];
    };
    render: { provider: string };
    next_token_id?: string;
}

/**
 * Who a generator's documents credit. The confirmed collaborators, in a stable
 * order so two publishes of one generator agree, and the administrator alone
 * for a generator deployed before collaborations existed.
 */
function creatorsOf(storage: GeneratorStorage): string[] {
    // `confirmed` is already only co-authors: the contract refuses
    // `accept_collaboration` from anyone outside `creditable`, so somebody
    // taking a cut cannot reach this list.
    const confirmed = storage.collab?.confirmed ?? [];
    if (confirmed.length === 0) return [storage.administrator];
    // Administrator first, the rest alphabetically. Stable across publishes,
    // and `creators[0]` is the person the work is attributed to rather than
    // whichever address happens to sort lowest.
    const rest = [...confirmed].sort();
    if (!rest.includes(storage.administrator)) return rest;
    return [storage.administrator, ...rest.filter((a) => a !== storage.administrator)];
}

/**
 * Latest activity block per contract, batched to stay under TzKT's row limit.
 * Contract storage and bigmaps change only on transactions targeting the
 * contract, so an unchanged block level guarantees no new mints or provider switches.
 */
export async function contractActivities(addresses: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const unique = [...new Set(addresses.filter((a) => ADDRESS.test(a)))];
    for (let i = 0; i < unique.length; i += CONTRACTS_BATCH) {
        const batch = unique.slice(i, i + CONTRACTS_BATCH);
        const rows = await tzkt<{ address?: string; lastActivity?: number }[]>("/v1/contracts", {
            "address.in": batch.join(","),
            limit: CONTRACTS_BATCH,
            select: "address,lastActivity",
        });
        for (const row of rows) {
            if (row.address && typeof row.lastActivity === "number") {
                out.set(row.address, row.lastActivity);
            }
        }
    }
    return out;
}

const providerCache = new Map<string, { lastActivity: number; provider: string }>();

/**
 * Generators this provider actually serves. Candidates come from contracts a
 * trusted factory originated and from `set_provider` events naming us, and each
 * one is confirmed against its own storage.
 */
export async function generatorsServed(): Promise<string[]> {
    const activities = new Map<string, number>();
    const unknownActivity = new Set<string>();

    // A generator deployed by a factory names its provider in its initial
    // storage and never emits `set_provider`, so an event scan alone never sees
    // a new generator until its artist happens to switch provider.
    const factories = await generatorsFactories();
    if (factories.length > 0) {
        let offset = 0;
        for (;;) {
            const originated = await tzkt<{ address?: string; lastActivity?: number }[]>(
                "/v1/contracts",
                {
                    "creator.in": factories.join(","),
                    limit: 500,
                    offset,
                    select: "address,lastActivity",
                },
            ).catch(() => []);
            for (const row of originated) {
                if (row.address && ADDRESS.test(row.address)) {
                    if (typeof row.lastActivity === "number") {
                        activities.set(row.address, row.lastActivity);
                    } else {
                        unknownActivity.add(row.address);
                    }
                }
            }
            if (originated.length < 500) break;
            offset += originated.length;
        }
    }

    // And a generator that switched to us after deploy, from a factory we do
    // not watch.
    const events = await tzkt<{ contract: { address: string } }[]>("/v1/contracts/events", {
        tag: "set_provider",
        "sort.desc": "id",
        limit: 1000,
    }).catch(() => []);
    for (const e of events) {
        const addr = e.contract?.address;
        if (addr && ADDRESS.test(addr) && !activities.has(addr)) {
            unknownActivity.add(addr);
        }
    }

    if (unknownActivity.size > 0) {
        const extra = await contractActivities([...unknownActivity]).catch(
            () => new Map<string, number>(),
        );
        for (const [addr, level] of extra) {
            activities.set(addr, level);
            unknownActivity.delete(addr);
        }
    }

    // Storage is the authority. A generator that no longer names us has
    // switched away, and its old event is still in the stream.
    const served: string[] = [];
    const list = [...new Set([...activities.keys(), ...unknownActivity])].filter(
        (a) => !BLOCKED_GENERATORS.has(a),
    );
    for (const address of list) {
        const level = activities.get(address);
        const cached = providerCache.get(address);
        if (cached && level !== undefined && cached.lastActivity === level) {
            if (cached.provider === PROVIDER_ADDRESS) served.push(address);
            continue;
        }
        let current: string | null;
        try {
            current = await tzkt<string | null>(`/v1/contracts/${address}/storage`, {
                path: "render.provider",
            });
        } catch {
            if (cached?.provider === PROVIDER_ADDRESS) served.push(address);
            continue;
        }
        const provider = typeof current === "string" ? current : "";
        if (level !== undefined) {
            providerCache.set(address, { lastActivity: level, provider });
        }
        if (provider === PROVIDER_ADDRESS) served.push(address);
    }
    return served;
}

/**
 * Name and description from the generator's own TZIP-16 document. Does not
 * catch a real failure here either — the per-generator scan already does
 * (`pendingIn(generator).catch(...)` in the daemon), so letting it through
 * means a transient outage skips this generator for a pass instead of
 * quietly minting pieces under an empty name.
 */
async function generatorFacts(
    generator: string,
): Promise<{ name: string; description: string; tags: string[] }> {
    const raw = await metadataKey(generator, "content");
    if (!raw) return { name: "", description: "", tags: [] };
    try {
        const doc = JSON.parse(raw) as { name?: string; description?: string; tags?: unknown };
        return {
            name: doc.name ?? "",
            description: doc.description ?? "",
            tags: cleanTags(doc.tags),
        };
    } catch {
        return { name: "", description: "", tags: [] };
    }
}

function royaltiesOf(storage: GeneratorStorage): Record<string, number> {
    return Object.fromEntries(
        Object.entries(storage.art.royalties ?? {}).map(([a, bps]) => [a, Number(bps)]),
    );
}

/**
 * A generator's declared mint-time parameters, same record `mint`, the mint
 * form and the viewer all resolve against — a direct contract call writes
 * raw bytes the contract never validates, and this is what keeps a piece from
 * seeing them unresolved and crashing before `ready()`.
 */
async function paramsSchemaOf(generator: string): Promise<ParamSpec[]> {
    const raw = await metadataKey(generator, "aleatory:params");
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as { params?: unknown };
        return Array.isArray(parsed?.params) ? (parsed.params as ParamSpec[]) : [];
    } catch {
        return [];
    }
}

/** The generator's opt-in `aleatory:nameTrait` declaration, absent for most generators. */
async function nameTraitOf(generator: string): Promise<string | undefined> {
    const raw = await metadataKey(generator, "aleatory:nameTrait");
    return raw?.trim() || undefined;
}

/** One key out of a generator's metadata big_map, decoded. */
/**
 * Does not catch. A genuinely absent key comes back as `null` cleanly (see
 * `tzkt`'s 204 handling) — a real failure (network, TzKT down) throws, and
 * callers that need params/libraries/nameTrait right must let that propagate
 * rather than read it as "declares nothing," which is a permanent wrong
 * render, not a retry.
 */
async function metadataKey(generator: string, key: string): Promise<string | undefined> {
    const row = await tzkt<{ value?: string } | null>(
        `/v1/contracts/${generator}/bigmaps/metadata/keys/${encodeURIComponent(key)}`,
    );
    const value = row?.value;
    return value ? hexToUtf8(value) : undefined;
}

/**
 * Every token id in a generator, oldest first, for a retry that covers the
 * whole generator. The queue treats a piece that already got a write as
 * finished, which is exactly when a rebuild is wanted.
 */
export async function tokenIdsIn(generator: string): Promise<string[]> {
    const out: string[] = [];
    let offset = 0;
    for (;;) {
        const rows = await tzkt<{ tokenId: string }[]>("/v1/tokens", {
            contract: generator,
            "sort.asc": "tokenId",
            limit: 200,
            offset,
            select: "tokenId",
        }).catch(() => []);
        if (rows.length === 0) break;
        for (const r of rows) out.push(typeof r === "string" ? r : r.tokenId);
        offset += rows.length;
        if (rows.length < 200) break;
    }
    return out;
}

interface TokenMetadataKeyRow {
    key: string;
    value?: { token_info?: Record<string, string> };
}

function safeHexToUtf8(hex: string): string {
    if (!hex) return "";
    try {
        return hexToUtf8(hex);
    } catch {
        return "";
    }
}

export async function pendingIn(generator: string): Promise<PendingPiece[]> {
    const storage = await tzkt<GeneratorStorage>(`/v1/contracts/${generator}/storage`);
    const pendingUri = hexToUtf8(storage.art.pending_metadata);
    // `code_uri` is sp.string on chain, not sp.bytes, so decoding it as hex
    // throws "not hex" on every generator published by pointer.
    const codeUri = storage.art.code_uri ?? "";
    requireAddress(storage.administrator, "administrator");

    // Still arriving in chunks, so nothing can have minted from it yet.
    if (!storage.art.code_sealed) return [];

    let code = "";
    if (storage.art.code) {
        code = await decodeCode(storage.art.code, storage.art.code_encoding ?? "identity");
        verifySource(code, storage.art.code_hash ?? "", generator);
    }

    if (storage.next_token_id === "0") return [];

    const waiting: PendingPiece[] = [];
    let meta: {
        libraries: DeclaredLibrary[];
        paramsSchema: ParamSpec[];
        nameTrait: string | undefined;
        facts: { name: string; description: string; tags: string[] };
        royalties: Record<string, number>;
        creators: string[];
    } | null = null;

    let offset = 0;
    // Read token_metadata in pages of 200 to avoid per-token TzKT calls.
    for (;;) {
        const rows =
            (await tzkt<TokenMetadataKeyRow[] | null>(
                `/v1/contracts/${generator}/bigmaps/token_metadata/keys`,
                { active: "true", limit: 200, offset, "sort.asc": "id" },
            )) ?? [];
        if (rows.length === 0) break;

        const matchingIds = rows
            .filter((r) => safeHexToUtf8(r.value?.token_info?.[""] ?? "") === pendingUri)
            .map((r) => r.key)
            .sort((a, b) => Number(a) - Number(b));

        if (matchingIds.length > 0 && !meta) {
            if (
                !code &&
                codeUri.startsWith("ipfs://") &&
                CID.test(codeUri.slice(7).split(/[/?#]/)[0])
            ) {
                // Only for a generator too large to carry on chain. A pointer is
                // written by whoever deployed the generator, so it is IPFS only and a
                // CID shape only.
                code = await fetchGenerator(codeUri);
                if (code) verifySource(code, storage.art.code_hash ?? "", generator);
            }
            if (!code) return [];

            // Read from the generator's own metadata: a provider does not need to know
            // what a "p5 sketch" is, only how to resolve what it was told. Not caught
            // — a real failure here means this generator is skipped this pass, not
            // that it silently declares no libraries a p5 piece then draws blank.
            const [rawLibs, paramsSchema, nameTrait, facts] = await Promise.all([
                metadataKey(generator, "aleatory:libraries"),
                paramsSchemaOf(generator),
                nameTraitOf(generator),
                generatorFacts(generator),
            ]);
            meta = {
                libraries: parseLibraries(rawLibs),
                paramsSchema,
                nameTrait,
                facts,
                royalties: royaltiesOf(storage),
                creators: creatorsOf(storage),
            };
        }

        if (meta) {
            for (let i = 0; i < matchingIds.length && waiting.length < BATCH; ) {
                const need = BATCH - waiting.length;
                const slice = matchingIds.slice(i, i + need);
                i += slice.length;
                const buys = await Promise.all(slice.map((id) => buyEvent(generator, id)));
                for (let j = 0; j < slice.length; j++) {
                    const buy = buys[j];
                    if (!buy) continue;
                    waiting.push({
                        generator,
                        tokenId: slice[j],
                        seed: buy.hash,
                        params: buy.params,
                        code,
                        codeUri,
                        codeEncoding: storage.art.code_encoding ?? "identity",
                        libraries: meta.libraries,
                        paramsSchema: meta.paramsSchema,
                        nameTrait: meta.nameTrait,
                        creators: meta.creators,
                        generatorName: meta.facts.name,
                        description: meta.facts.description,
                        tags: meta.facts.tags,
                        royalties: meta.royalties,
                        codeHash: storage.art.code_hash ?? "",
                    });
                }
            }
            if (waiting.length >= BATCH) return waiting;
        }

        offset += rows.length;
        if (rows.length < 200) break;
    }
    return waiting;
}

/** The buy that minted a piece: its hash is the seed, its payload the params. */
async function buyEvent(
    contract: string,
    tokenId: string,
): Promise<{ hash: string; params: string } | null> {
    const events = await tzkt<
        { payload: { token_id: string; params: string }; transactionId: number }[]
    >("/v1/contracts/events", {
        contract,
        tag: "mint",
        "payload.token_id": tokenId,
        limit: 1,
    }).catch(() => []);

    const match = events[0];
    if (!match) return null;

    const ops = await tzkt<string[]>("/v1/operations/transactions", {
        id: match.transactionId,
        limit: 1,
        select: "hash",
    }).catch(() => []);
    if (!ops[0]) return null;

    let params = "";
    try {
        params = match.payload?.params ? hexToUtf8(match.payload.params) : "";
    } catch {
        params = "";
    }
    return { hash: ops[0], params };
}

/** Fetch a generator, with a ceiling and a clock on it. */
/**
 * ALEATORY-001 §9.2. For a generator published by pointer this is the only
 * thing standing between a gateway and what gets drawn.
 */
function verifySource(code: string, codeHashHex: string, generator: string): void {
    const want = codeHashHex.replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(want)) {
        throw new UnrenderableCodeError(`${generator} records no usable code_hash`);
    }
    const got = createHash("sha256").update(code, "utf8").digest("hex");
    if (got !== want) {
        throw new UnrenderableCodeError(`${generator} source is ${got}, storage records ${want}`);
    }
}

async function fetchGenerator(codeUri: string): Promise<string> {
    const cid = codeUri.slice(7).split(/[/?#]/)[0];
    const res = await fetch(`${IPFS_GATEWAY}/${cid}`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`generator ${res.status}`);

    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > MAX_GENERATOR_BYTES) throw new Error("generator too large");

    const body = await res.arrayBuffer();
    if (body.byteLength > MAX_GENERATOR_BYTES) throw new Error("generator too large");
    return new TextDecoder().decode(body);
}

/** Draw one piece, through Browser Run's REST endpoint. */
async function render(piece: PendingPiece, params: ParamValues): Promise<RenderResult> {
    const config = renderConfigFromEnv();
    if (!config) throw new Error("rendering is not configured");
    // Throws rather than rendering without them. A p5 sketch drawn with no p5
    // produces a blank frame, and the token would carry it permanently.
    const deps = await resolveLibraries(piece.libraries);

    return renderPiece({ code: piece.code, seed: piece.seed, params, deps }, config);
}

/** The generator, out of storage. `gzip` only when it would not otherwise fit. */
async function decodeCode(hex: string, encoding: string): Promise<string> {
    const clean = (hex || "").replace(/^0x/, "");
    if (!clean) return "";
    const bytes = Buffer.from(clean, "hex");
    if (encoding !== "gzip") return bytes.toString("utf8");
    const { gunzipSync } = await import("node:zlib");
    try {
        return gunzipSync(bytes, { maxOutputLength: MAX_GENERATOR_BYTES }).toString("utf8");
    } catch (e) {
        // The bytes are on-chain and immutable, so this is not a bad gateway
        // pass: code_encoding says gzip and the stored bytes do not gunzip, or
        // unpack past the ceiling, on every future attempt too.
        throw new UnrenderableCodeError(
            `code_encoding is gzip but the stored bytes will not decompress: ${
                e instanceof Error ? e.message : e
            }`,
        );
    }
}

/**
 * Pin bytes this renderer produced. Only ever our own output: accepting bytes
 * from a caller would make this an open upload endpoint.
 */
export async function pin(bytes: Uint8Array, name: string, type = "image/png"): Promise<string> {
    const form = new FormData();
    form.append("file", new Blob([bytes as BlobPart], { type }), name);
    const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
        method: "POST",
        headers: { authorization: `Bearer ${PINATA_JWT}` },
        body: form,
    });
    if (!res.ok) throw new Error(`pin ${res.status}`);
    return `ipfs://${((await res.json()) as { IpfsHash: string }).IpfsHash}`;
}

/**
 * Ask the public gateway for something we just pinned. A gateway other than the
 * pinning service answers with nothing until something asks it to fetch the
 * content across the network, which can take a few seconds after Pinata's own
 * API already answered 200 — that response means the upload was accepted, not
 * that it is globally fetchable yet.
 *
 * Awaited while the operation is confirming on chain: an indexer cannot read
 * the token's metadata URI until the block lands, so warming during block
 * confirmation prepares the gateway before any indexer sees the event, without
 * stalling the queue when the gateway is slow.
 */
const WARM_ATTEMPTS = 3;
export async function warmGateway(uri: string): Promise<void> {
    const cid = uri.replace(/^ipfs:\/\//, "").split(/[/?#]/)[0];
    if (!cid) return;
    let confirmed = false;
    for (let attempt = 1; attempt <= WARM_ATTEMPTS; attempt++) {
        const res = await fetch(`${IPFS_GATEWAY}/${cid}`, {
            signal: AbortSignal.timeout(8_000),
        }).catch(() => null);
        if (res?.ok) {
            confirmed = true;
            break;
        }
        if (attempt < WARM_ATTEMPTS) await new Promise((r) => setTimeout(r, attempt * 2000));
    }
    // Publishing proceeds either way (see handle()) — this never blocked that
    // on principle. Logged so exhausting the attempts is visible to whoever is
    // watching the daemon, not silent.
    if (!confirmed) console.error(`gateway never confirmed ${cid} after ${WARM_ATTEMPTS} tries`);
}

/**
 * Ask the site too. Everything that shows a picture points at `/api/img/{cid}`,
 * which reads a gateway once and is cached for a year afterwards, so warming
 * the gateway alone leaves that route cold.
 *
 * The first request is usually Discord building an embed for the stats bot's
 * announcement, seconds after the publish, and a miss there is permanent: it
 * caches the absence against the URL and does not ask again.
 */
export async function warmSite(imageUri: string): Promise<void> {
    const cid = imageUri.replace(/^ipfs:\/\//, "").split(/[/?#]/)[0];
    const site = (process.env.ALEA_SITE_URL || "").replace(/\/+$/, "");
    if (!cid || !site) return;
    await fetch(`${site}/api/img/${cid}`, { signal: AbortSignal.timeout(15_000) }).catch(() => {});
}

export async function pinJson(doc: unknown, name: string): Promise<string> {
    const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
        method: "POST",
        headers: {
            authorization: `Bearer ${PINATA_JWT}`,
            "content-type": "application/json",
        },
        body: JSON.stringify({ pinataContent: doc, pinataMetadata: { name } }),
    });
    if (!res.ok) throw new Error(`pin json ${res.status}`);
    return `ipfs://${((await res.json()) as { IpfsHash: string }).IpfsHash}`;
}

const CHAINS: Record<string, Network> = {
    NetXdQprcVkpaWU: "mainnet",
    NetXsqzbfFenSTS: "shadownet",
};

/** The network this provider is on, which its node knows and no setting has to say. */
export async function nodeNetwork(): Promise<Network> {
    const chain = await new TezosToolkit(RPC).rpc.getChainId();
    const network = CHAINS[chain];
    if (!network)
        throw new Error(`the node is on ${chain}, which is neither mainnet nor shadownet`);
    return network;
}

/**
 * One toolkit for the whole invocation. Each publish reads the agent's counter,
 * so separate instances issuing concurrently collide and one operation is
 * rejected.
 */
let toolkit: TezosToolkit | null = null;
async function signer(): Promise<TezosToolkit> {
    if (!toolkit) {
        toolkit = new TezosToolkit(RPC);
        const s = await InMemorySigner.fromSecretKey(AGENT_SK);
        toolkit.setSignerProvider(s);
        await ensureRevealed(toolkit, s);
    }
    return toolkit;
}

/**
 * Reveal the agent's key, once, before it sends anything.
 *
 * A Tezos account cannot transact until its public key is on chain. Taquito
 * bundles the reveal with the first operation, and on this chain
 * `hard_gas_limit_per_operation` equals the per-block limit, so the bundle
 * overflows and the batch is refused. The symptom is a funded agent that has
 * never landed an operation. Sent by hand for the same reason estimation is
 * skipped below.
 */
export async function ensureRevealed(tezos: TezosToolkit, s: InMemorySigner): Promise<void> {
    const pkh = await s.publicKeyHash();
    if (await tezos.rpc.getManagerKey(pkh).catch(() => null)) return;

    const branch = (await tezos.rpc.getBlockHeader()).hash;
    const protocol = (await tezos.rpc.getProtocols()).protocol;
    const counter = parseInt((await tezos.rpc.getContract(pkh)).counter ?? "0", 10);
    const contents = [
        {
            kind: "reveal",
            source: pkh,
            // A public key and the envelope, nothing else.
            fee: String(feeFor({ gas: 5_000, bytes: 100 })),
            counter: String(counter + 1),
            gas_limit: "5000",
            storage_limit: "0",
            public_key: await s.publicKey(),
        },
    ];
    const forged = await tezos.rpc.forgeOperations({ branch, contents } as never);
    const sig = await s.sign(forged, new Uint8Array([3]));
    await tezos.rpc.preapplyOperations([
        { branch, contents, protocol, signature: sig.prefixSig },
    ] as never);
    const hash = await tezos.rpc.injectOperation(sig.sbytes);
    console.log(`revealing agent key, op ${hash}`);

    for (let i = 0; i < 45; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        if (await tezos.rpc.getManagerKey(pkh).catch(() => null)) return;
    }
    throw new Error(`agent key reveal not confirmed (op ${hash})`);
}

async function publish(piece: PendingPiece, metadataUri: string): Promise<string> {
    const tezos = await signer();
    const generator = await tezos.contract.at(piece.generator);
    const call = generator.methodsObject.set_token_metadata({
        token_id: piece.tokenId,
        metadata_uri: Buffer.from(metadataUri, "utf-8").toString("hex"),
    });

    // Neither can be estimated here: Taquito simulates at
    // `hard_gas_limit_per_operation`, which on this chain equals the per-block
    // limit, so the simulation is refused with gas_exhausted.block.
    //
    // The fee follows from the gas limit. A baker's minimum is roughly 100 +
    // 0.1 per gas unit + 1 per byte, in mutez, charged against the limit
    // declared and not the gas consumed, so a generous limit raises the floor.
    // Paying under it injects, returns a hash, and sits in the mempool until it
    // expires.
    const GAS_LIMIT = 50_000;
    // The parameter: a token id and an IPFS URI. `feeFor` adds the envelope
    // and the margin, so this is the payload alone and not a guess at the
    // whole operation.
    const BYTES = 400;
    const fee = feeFor({ gas: GAS_LIMIT, bytes: BYTES });

    return agentTurns.forPiece(async () => {
        const op = await call.send({ gasLimit: GAS_LIMIT, storageLimit: 300, fee });

        // Read before the confirmation, so a process that dies here can tell
        // "already sent" from "never sent".
        const hash = op.hash;
        await op.confirmation();
        return hash;
    });
}

/**
 * Build one piece by hand, ignoring the queue. The queue finds pieces still
 * holding the pending document, which excludes one that got a write and needs a
 * better one.
 */
export async function pieceAt(generator: string, tokenId: string): Promise<PendingPiece> {
    const storage = await tzkt<GeneratorStorage>(`/v1/contracts/${generator}/storage`);
    requireAddress(storage.administrator, "administrator");

    let code = "";
    if (storage.art.code) {
        code = await decodeCode(storage.art.code, storage.art.code_encoding ?? "identity");
    } else {
        // sp.string on chain, not sp.bytes. See `pendingIn`.
        const codeUri = storage.art.code_uri ?? "";
        if (codeUri.startsWith("ipfs://") && CID.test(codeUri.slice(7).split(/[/?#]/)[0])) {
            code = await fetchGenerator(codeUri);
        }
    }
    if (!code) throw new Error(`${generator} has no source`);
    verifySource(code, storage.art.code_hash ?? "", generator);

    const [mint, rawLibs, paramsSchema, nameTrait, facts] = await Promise.all([
        buyEvent(generator, tokenId),
        metadataKey(generator, "aleatory:libraries"),
        paramsSchemaOf(generator),
        nameTraitOf(generator),
        generatorFacts(generator),
    ]);
    if (!mint) throw new Error(`${generator} #${tokenId} has no mint event`);

    return {
        generator,
        tokenId,
        seed: mint.hash,
        params: mint.params,
        code,
        codeUri: storage.art.code_uri ?? "",
        codeEncoding: storage.art.code_encoding ?? "identity",
        libraries: parseLibraries(rawLibs),
        paramsSchema,
        nameTrait,
        creators: creatorsOf(storage),
        generatorName: facts.name,
        description: facts.description,
        tags: facts.tags,
        royalties: royaltiesOf(storage),
        codeHash: storage.art.code_hash ?? "",
    };
}

export interface PreparedPiece {
    imageUri: string;
    metadataUri: string;
}

/**
 * Draw one piece, pin its image and its TZIP-21 document.
 *
 * Separated from `publish` so the next piece can render and pin while the
 * previous one waits for a block confirmation on the agent's single counter.
 */
export async function prepare(piece: PendingPiece): Promise<PreparedPiece> {
    // Resolved once, fed to both the render and the document it is recorded
    // in — resolving twice is how the two end up disagreeing about what a
    // piece actually saw. A direct contract call can write params the schema
    // never allows; resolveParams clamps or defaults rather than throwing, so
    // this can never be why a piece fails to render.
    const params = decodeParams(piece.paramsSchema, piece.params);
    const { png, features, autoCaptured } = await render(piece, params);
    // Conforming (ALEATORY-001 §9 step 6), not an error — this still
    // publishes. Logged because it's the permanent image saying it may be
    // half-drawn, and that's worth a human's attention even when nothing
    // here is going to retry over it.
    if (autoCaptured) {
        console.error(
            `${piece.generator} #${piece.tokenId} auto-captured on the timeout, not ready()`,
        );
    }
    const imageUri = await pin(png, `${piece.generator}-${piece.tokenId}.png`);

    // Shared with the studio and covered by the golden tests. A document
    // assembled here instead is how a provider ships pieces with no royalties.
    const doc = buildPieceDocument({
        generatorName: piece.generatorName,
        description: piece.description,
        tags: piece.tags,
        creators: piece.creators,
        // The source is in this contract's storage unless it was too large
        // to carry there, which is the only case a pointer exists for.
        codeStorage: piece.codeUri || "art.code",
        codeEncoding: piece.codeEncoding,
        tokenId: Number(piece.tokenId),
        imageUri: imageUri,
        seed: piece.seed,
        codeHash: piece.codeHash,
        params,
        features,
        nameTrait: piece.nameTrait,
        // Basis points, and TZIP-21 with `decimals: 4` is the same unit.
        royalties: { decimals: 4, shares: piece.royalties },
    });

    // Who rendered it. The publish event records the agent that signed, and
    // agents rotate, so the provider contract is the durable answer.
    const withProvider = { ...doc, aleaProvider: PROVIDER_ADDRESS };

    const metadataUri = await pinJson(withProvider, `${piece.generator}-${piece.tokenId}.json`);
    return { imageUri, metadataUri };
}

/**
 * Write the pinned document to the token and warm the gateway and site image
 * proxy in parallel while the block confirms.
 */
export async function commit(piece: PendingPiece, prepared: PreparedPiece): Promise<string> {
    const warmed = Promise.all([
        warmGateway(prepared.imageUri),
        warmGateway(prepared.metadataUri),
        warmSite(prepared.imageUri),
    ]);
    const hash = await publish(piece, prepared.metadataUri);
    await warmed;
    return hash;
}

export async function handle(piece: PendingPiece): Promise<string> {
    const prepared = await prepare(piece);
    return commit(piece, prepared);
}
