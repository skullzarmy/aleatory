/**
 * Server-only Genuary 2027 mutable event store backed by the site's Redis
 * store (`src/lib/cache.ts`) under keys namespaced `genuary27:`.
 *
 * Uses per-record Redis hashes, a set for jurors, and an append-only list for
 * the audit log so concurrent writes to different days, awards, or entries
 * never overwrite each other. Redis transport/server failures throw
 * `StoreUnavailableError`; public pages catch it via `safePublicRead` to render
 * their last good state.
 */
import { BLOCKED_GENERATORS } from "./blocklist";
import { getRedis } from "./cache";
import { GENUARY_DAYS, getGenuaryClockState, type GenuaryAwardId } from "./genuary";
import {
    canonicalWalletPairKey,
    cupTransactionKey,
    type CupConsoleInputs,
    type CupFinalResult,
} from "./genuary-cup-core.mjs";
import {
    GENUARY_START_ISO,
    compareAddresses,
    filterActiveEntriesAt,
    isTezosWalletAddress,
    normalizeWindowStartIso,
    type DrawForfeitRecord,
    type FrozenDrawResult,
    type PayoutTransfer,
} from "./genuary-draw-core.mjs";

export const STORE_UNAVAILABLE_MESSAGE =
    "The event store is unreachable. Nothing was changed. Try again.";

export class StoreUnavailableError extends Error {
    constructor(message: string = STORE_UNAVAILABLE_MESSAGE, options?: { cause?: unknown }) {
        super(message);
        this.name = "StoreUnavailableError";
        if (options?.cause !== undefined) {
            (this as { cause?: unknown }).cause = options.cause;
        }
    }
}

function sanitizeScopePart(raw: string | undefined, fallback: string): string {
    const clean = (raw ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return clean || fallback;
}

/**
 * Returns the active network and deploy context for scoping Redis keys so
 * mainnet, shadownet, and each deploy preview isolate their own data even when
 * sharing one Upstash database.
 */
export function getGenuaryStoreScope(): { readonly network: string; readonly context: string } {
    const network = sanitizeScopePart(process.env.NEXT_PUBLIC_TEZOS_NETWORK, "shadownet");
    const rawCtx = process.env.GENUARY_DEPLOY_CONTEXT?.trim().toLowerCase();
    const reviewId = process.env.GENUARY_REVIEW_ID?.trim();
    let context: string;
    if (rawCtx === "deploy-preview" && reviewId) {
        context = sanitizeScopePart(`deploy-preview-${reviewId}`, "deploy-preview");
    } else if (rawCtx) {
        context = sanitizeScopePart(rawCtx, "local");
    } else {
        context = "local";
    }
    return { network, context };
}

export function getGenuaryStorePrefix(): string {
    const { network, context } = getGenuaryStoreScope();
    return `genuary27:${network}:${context}:`;
}

export const GENUARY_STORE_KEYS = {
    get prompts() {
        return `${getGenuaryStorePrefix()}prompts`;
    },
    get promptsPublishedAt() {
        return `${getGenuaryStorePrefix()}prompts-published-at`;
    },
    get freeEntries() {
        return `${getGenuaryStorePrefix()}free-entries`;
    },
    get results() {
        return `${getGenuaryStorePrefix()}results`;
    },
    get forfeits() {
        return `${getGenuaryStorePrefix()}forfeits`;
    },
    get legacyBallots() {
        return `${getGenuaryStorePrefix()}ballots`;
    },
    get ballotsPrefix() {
        return `${getGenuaryStorePrefix()}ballots:`;
    },
    get picks() {
        return `${getGenuaryStorePrefix()}picks`;
    },
    get payouts() {
        return `${getGenuaryStorePrefix()}payouts`;
    },
    get blocklist() {
        return `${getGenuaryStorePrefix()}blocklist`;
    },
    get ineligible() {
        return `${getGenuaryStorePrefix()}ineligible`;
    },
    get jurors() {
        return `${getGenuaryStorePrefix()}jurors`;
    },
    get audit() {
        return `${getGenuaryStorePrefix()}audit`;
    },
    get cupIneligible() {
        return `${getGenuaryStorePrefix()}cup-ineligible`;
    },
    get cupLinks() {
        return `${getGenuaryStorePrefix()}cup-links`;
    },
    get cupDisqualified() {
        return `${getGenuaryStorePrefix()}cup-disqualified`;
    },
    get cupExcluded() {
        return `${getGenuaryStorePrefix()}cup-excluded`;
    },
    get cupResult() {
        return `${getGenuaryStorePrefix()}cup-result`;
    },
};

export function ballotsKeyForAward(award: GenuaryAwardId): string {
    return `${GENUARY_STORE_KEYS.ballotsPrefix}${award}`;
}

export interface StoredPrompt {
    readonly title: string;
    readonly credit?: string;
}

export interface StoredFreeEntry {
    readonly address: string;
    readonly workUrl: string;
    readonly receivedAt: string;
}

export interface StoredDayFreeEntries {
    readonly entries: StoredFreeEntry[];
    readonly closedAt?: string;
}

export interface StoredBallot {
    readonly ranking: [string, string, string] | string[];
    readonly conflicts: string[];
    readonly signature: string;
    readonly publicKey?: string;
    readonly ballotJson?: string;
    readonly signedMessage?: string;
    readonly signedAt: string;
}

export interface StoredPick {
    readonly generator: string;
    readonly wallet: string;
    readonly creators?: string[];
    readonly announcement: string;
    readonly publishedAt: string;
    readonly declined?: boolean;
    readonly splitWinners?: { readonly generator: string; readonly wallet: string }[];
}

export type PayoutStatus =
    | "awaiting-signature"
    | "confirming"
    | "paid"
    | "needs-review"
    | "cancelled";

export interface StoredCancelledPayout {
    readonly transfers: PayoutTransfer[];
    readonly payoutWallet?: string;
    readonly preparedBy?: string;
    readonly preparedAt?: string;
    readonly cancelledAt: string;
    readonly cancelledBy?: string;
    readonly cancelledReason: string;
}

export interface StoredPayout {
    readonly status?: PayoutStatus;
    readonly transfers: PayoutTransfer[];
    readonly payoutWallet?: string;
    readonly externalSigning?: boolean;
    readonly includesGrandCarryoverTez?: number;
    readonly preparedBy?: string;
    readonly preparedAt?: string;
    readonly expiresAt?: string;
    readonly opHash?: string;
    readonly sender?: string;
    readonly paidAt?: string;
    readonly confirmedAt?: string;
    readonly mismatchDetails?: string[];
    readonly resolvedReason?: string;
    readonly resolvedAt?: string;
    readonly cancelledAt?: string;
    readonly cancelledBy?: string;
    readonly cancelledReason?: string;
    readonly history?: readonly StoredCancelledPayout[];
}

export interface ExclusionPeriod {
    readonly addedAt: string;
    readonly removedAt?: string;
    readonly removedReason?: string;
    readonly reason?: string;
}

export interface StoredJurorEntry {
    readonly addedAt: string;
    readonly removedAt?: string;
    readonly removedReason?: string;
    readonly periods?: readonly ExclusionPeriod[];
}

export type StoredForfeit = DrawForfeitRecord;

export interface StoredBlocklistEntry {
    readonly reason: string;
    readonly addedAt: string;
    readonly removedAt?: string;
    readonly removedReason?: string;
}

export interface EffectiveBlocklistEntry {
    readonly address: string;
    readonly reason: string;
    readonly addedAt: string | null;
    readonly removedAt?: string | null;
    readonly removedReason?: string | null;
    readonly source: "code" | "console";
}

export interface StoredIneligibleEntry {
    readonly reason: string;
    readonly addedAt: string;
    readonly removedAt?: string;
    readonly removedReason?: string;
    readonly periods?: readonly ExclusionPeriod[];
}

export interface EffectiveIneligibleEntry {
    readonly address: string;
    readonly reason: string;
    readonly addedAt: string | null;
    readonly removedAt?: string | null;
    readonly removedReason?: string | null;
    readonly source: "juror" | "console";
}

export interface AuditLogEntry {
    readonly at: string;
    readonly actor: string;
    readonly action: string;
    readonly target: string;
    readonly before: unknown;
    readonly after: unknown;
}

export type GenuaryPayoutKey = GenuaryAwardId | "cup";

export interface StoredCupLink {
    readonly walletA: string;
    readonly walletB: string;
    readonly reason: string;
    readonly addedAt: string;
    readonly removedAt?: string;
    readonly removedReason?: string;
}

export interface StoredCupDisqualification {
    readonly address: string;
    readonly reason: string;
    readonly addedAt: string;
    readonly removedAt?: string;
    readonly removedReason?: string;
}

export interface StoredCupExclusion {
    readonly key: string;
    readonly opHash: string;
    readonly contentIndex?: number | null;
    readonly reason: string;
    readonly addedAt: string;
    readonly removedAt?: string;
    readonly removedReason?: string;
}

export type StoredCupFinalResult = CupFinalResult;

export interface PublicChangeEntry {
    readonly at: string;
    readonly action:
        | "blocklist.add"
        | "blocklist.remove"
        | "ineligible.add"
        | "ineligible.remove"
        | "day.close"
        | "day.reopen"
        | "prize.forfeit"
        | "pick.publish"
        | "pick.decline"
        | "payout.record"
        | "payout.resolve"
        | "prompts.publish"
        | "cup.ineligible.add"
        | "cup.ineligible.remove"
        | "cup.link"
        | "cup.unlink"
        | "cup.disqualify"
        | "cup.reinstate"
        | "cup.exclude"
        | "cup.restore"
        | "cup.finalize"
        | "cup.reopen"
        | "cup.forfeit";
    readonly target: string;
    readonly summary: string;
    readonly detail?: string;
    readonly opHash?: string;
}

const VALID_AWARDS: readonly GenuaryAwardId[] = ["week-1", "week-2", "week-3", "week-4", "grand"];
const VALID_AWARD_SET = new Set<string>(VALID_AWARDS);
const VALID_PAYOUT_KEYS: readonly GenuaryPayoutKey[] = [...VALID_AWARDS, "cup"];
const VALID_PAYOUT_KEY_SET = new Set<string>(VALID_PAYOUT_KEYS);
const KT1_RE = /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/;

// Process-local fallback store for offline dev and unit tests when Redis is unset.
const memHashes = new Map<string, Map<string, string>>();
const memSets = new Map<string, Set<string>>();
const memLists = new Map<string, string[]>();
const memStrings = new Map<string, string>();
const loggedMalformed = new Set<string>();
const lastGoodCache = new Map<string, unknown>();

const migrationPromises = new Map<string, Promise<void>>();
let simulatedFailureError: Error | null = null;
let warnedMissingRedis = false;

// Lua scripts for atomic hash-field read (preserving exact raw bytes) and CAS write.
const LUA_HGET_RAW =
    "local v = redis.call('HGET', KEYS[1], ARGV[1]); if not v then return '' else return 'RAW:' .. v end";
const LUA_HSET_CAS =
    "local cur = redis.call('HGET', KEYS[1], ARGV[1]); if (not cur and ARGV[2] == '') or (cur == ARGV[2]) then redis.call('HSET', KEYS[1], ARGV[1], ARGV[3]); return 1 else return 0 end";

function warnMalformedOnce(key: string, detail: string) {
    if (loggedMalformed.has(key)) return;
    loggedMalformed.add(key);
    console.warn("[genuary-store] ignoring malformed data for %s: %s", key, detail);
}

export function requiresPersistentStore(): boolean {
    if (process.env.NEXT_PHASE === "phase-production-build") return false;
    const ctx = process.env.GENUARY_DEPLOY_CONTEXT?.trim().toLowerCase();
    if (ctx === "production" || ctx === "deploy-preview" || ctx === "branch-deploy") return true;
    return process.env.NODE_ENV === "production";
}

export function isRedisConfigured(): boolean {
    return Boolean(
        process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim(),
    );
}

/**
 * Logs a clear warning when Upstash Redis is unconfigured in a deployed
 * environment so the rest of the site starts normally while Genuary pages
 * degrade to their unavailable state.
 */
export function warnIfRedisUnconfigured(): boolean {
    if (!requiresPersistentStore() || isRedisConfigured()) return false;
    if (!warnedMissingRedis) {
        warnedMissingRedis = true;
        console.warn(
            "[genuary-store] UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not set. The site will run normally, and Genuary pages will show their unavailable state.",
        );
    }
    return true;
}

/**
 * Throws `StoreUnavailableError` in production or preview environments when
 * Upstash Redis is not configured. Local dev and unit tests use the in-process
 * fallback.
 */
export function assertRedisConfigured(): void {
    if (!requiresPersistentStore()) return;
    if (!isRedisConfigured()) {
        warnIfRedisUnconfigured();
        throw new StoreUnavailableError(
            "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not configured.",
        );
    }
}

export function resetGenuaryStoreForTesting() {
    memHashes.clear();
    memSets.clear();
    memLists.clear();
    memStrings.clear();
    loggedMalformed.clear();
    lastGoodCache.clear();
    migrationPromises.clear();
    simulatedFailureError = null;
    warnedMissingRedis = false;
}

/** Test hook to simulate Redis transport/outage errors without touching stored data. */
export function setSimulatedStoreFailureForTesting(err: Error | null) {
    simulatedFailureError = err;
}

/** Test hook to seed a legacy single-key JSON string value in the memory store. */
export function seedLegacyMemoryKeyForTesting(key: string, value: unknown) {
    memStrings.set(key, JSON.stringify(value));
    migrationPromises.clear();
}

function assertNotSimulatedFailure(): void {
    if (simulatedFailureError) {
        throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE, {
            cause: simulatedFailureError,
        });
    }
}

function getActiveRedis() {
    assertRedisConfigured();
    assertNotSimulatedFailure();
    return getRedis();
}

function wrapRedisError(op: string, key: string, err: unknown): never {
    if (err instanceof StoreUnavailableError) throw err;
    console.error("[genuary-store] %s failed for %s:", op, key, err);
    throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE, { cause: err });
}

function parseMaybeJson(raw: unknown, key: string): unknown {
    if (typeof raw !== "string") return raw;
    try {
        return JSON.parse(raw);
    } catch (err) {
        warnMalformedOnce(key, err instanceof Error ? err.message : "invalid JSON");
        return null;
    }
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseDayKey(raw: string): number | null {
    if (!/^\d{1,2}$/.test(raw)) return null;
    const n = Number.parseInt(raw, 10);
    return n >= 1 && n <= GENUARY_DAYS ? n : null;
}

/**
 * Migrates any legacy single-key JSON strings written before per-field hashes,
 * sets, and lists were introduced. Idempotent and safe to run at any time.
 */
export async function migrateLegacyGenuaryStore(): Promise<void> {
    const redis = getActiveRedis();

    const hashKeys = [
        GENUARY_STORE_KEYS.prompts,
        GENUARY_STORE_KEYS.freeEntries,
        GENUARY_STORE_KEYS.results,
        GENUARY_STORE_KEYS.picks,
        GENUARY_STORE_KEYS.payouts,
        GENUARY_STORE_KEYS.blocklist,
        GENUARY_STORE_KEYS.ineligible,
    ];

    if (redis) {
        try {
            for (const key of hashKeys) {
                const t = await redis.type(key);
                if (t !== "string") continue;
                const legacy = await redis.get<unknown>(key);
                await redis.del(key);
                const obj = parseMaybeJson(legacy, key);
                if (isRecord(obj)) {
                    const fields: Record<string, string> = {};
                    for (const [k, v] of Object.entries(obj)) {
                        fields[k] = JSON.stringify(v);
                    }
                    if (Object.keys(fields).length > 0) {
                        await redis.hset(key, fields);
                    }
                }
            }

            if ((await redis.type(GENUARY_STORE_KEYS.legacyBallots)) === "string") {
                const legacy = await redis.get<unknown>(GENUARY_STORE_KEYS.legacyBallots);
                const obj = parseMaybeJson(legacy, GENUARY_STORE_KEYS.legacyBallots);
                if (isRecord(obj)) {
                    for (const [award, byJuror] of Object.entries(obj)) {
                        if (!VALID_AWARD_SET.has(award) || !isRecord(byJuror)) continue;
                        const fields: Record<string, string> = {};
                        for (const [juror, ballot] of Object.entries(byJuror)) {
                            fields[juror] = JSON.stringify(ballot);
                        }
                        if (Object.keys(fields).length > 0) {
                            await redis.hset(ballotsKeyForAward(award as GenuaryAwardId), fields);
                        }
                    }
                }
                await redis.del(GENUARY_STORE_KEYS.legacyBallots);
            }

            const jurorsType = await redis.type(GENUARY_STORE_KEYS.jurors);
            if (jurorsType === "string") {
                const legacy = await redis.get<unknown>(GENUARY_STORE_KEYS.jurors);
                const arr = parseMaybeJson(legacy, GENUARY_STORE_KEYS.jurors);
                await redis.del(GENUARY_STORE_KEYS.jurors);
                if (Array.isArray(arr)) {
                    const fields: Record<string, string> = {};
                    const addedAt = getGenuaryWindowStartIso();
                    for (const addr of arr) {
                        if (isTezosWalletAddress(addr)) {
                            fields[addr] = JSON.stringify({ addedAt });
                        }
                    }
                    if (Object.keys(fields).length > 0) {
                        await redis.hset(GENUARY_STORE_KEYS.jurors, fields);
                    }
                }
            } else if (jurorsType === "set") {
                const members = await redis.smembers<string[]>(GENUARY_STORE_KEYS.jurors);
                await redis.del(GENUARY_STORE_KEYS.jurors);
                if (Array.isArray(members) && members.length > 0) {
                    const fields: Record<string, string> = {};
                    const addedAt = getGenuaryWindowStartIso();
                    for (const addr of members) {
                        if (isTezosWalletAddress(addr)) {
                            fields[addr] = JSON.stringify({ addedAt });
                        }
                    }
                    if (Object.keys(fields).length > 0) {
                        await redis.hset(GENUARY_STORE_KEYS.jurors, fields);
                    }
                }
            }

            if ((await redis.type(GENUARY_STORE_KEYS.audit)) === "string") {
                const legacy = await redis.get<unknown>(GENUARY_STORE_KEYS.audit);
                const arr = parseMaybeJson(legacy, GENUARY_STORE_KEYS.audit);
                await redis.del(GENUARY_STORE_KEYS.audit);
                if (Array.isArray(arr) && arr.length > 0) {
                    // Legacy array was newest-first; LPUSH from oldest to newest preserves order.
                    for (let i = arr.length - 1; i >= 0; i--) {
                        await redis.lpush(GENUARY_STORE_KEYS.audit, JSON.stringify(arr[i]));
                    }
                }
            }
        } catch (err) {
            wrapRedisError("migrate", "genuary27:*", err);
        }
        return;
    }

    // In-memory legacy migration for local dev/tests.
    for (const key of hashKeys) {
        const raw = memStrings.get(key);
        if (raw === undefined) continue;
        memStrings.delete(key);
        const obj = parseMaybeJson(raw, key);
        if (isRecord(obj)) {
            const map = memHashes.get(key) ?? new Map<string, string>();
            for (const [k, v] of Object.entries(obj)) {
                map.set(k, JSON.stringify(v));
            }
            memHashes.set(key, map);
        }
    }
    const legacyBallots = memStrings.get(GENUARY_STORE_KEYS.legacyBallots);
    if (legacyBallots !== undefined) {
        memStrings.delete(GENUARY_STORE_KEYS.legacyBallots);
        const obj = parseMaybeJson(legacyBallots, GENUARY_STORE_KEYS.legacyBallots);
        if (isRecord(obj)) {
            for (const [award, byJuror] of Object.entries(obj)) {
                if (!VALID_AWARD_SET.has(award) || !isRecord(byJuror)) continue;
                const k = ballotsKeyForAward(award as GenuaryAwardId);
                const map = memHashes.get(k) ?? new Map<string, string>();
                for (const [juror, ballot] of Object.entries(byJuror)) {
                    map.set(juror, JSON.stringify(ballot));
                }
                memHashes.set(k, map);
            }
        }
    }
    const legacyJurors = memStrings.get(GENUARY_STORE_KEYS.jurors);
    if (legacyJurors !== undefined) {
        memStrings.delete(GENUARY_STORE_KEYS.jurors);
        const arr = parseMaybeJson(legacyJurors, GENUARY_STORE_KEYS.jurors);
        if (Array.isArray(arr)) {
            const map = memHashes.get(GENUARY_STORE_KEYS.jurors) ?? new Map<string, string>();
            const addedAt = getGenuaryWindowStartIso();
            for (const a of arr) {
                if (isTezosWalletAddress(a)) map.set(a, JSON.stringify({ addedAt }));
            }
            memHashes.set(GENUARY_STORE_KEYS.jurors, map);
        }
    }
    const legacyJurorsSet = memSets.get(GENUARY_STORE_KEYS.jurors);
    if (legacyJurorsSet) {
        memSets.delete(GENUARY_STORE_KEYS.jurors);
        const map = memHashes.get(GENUARY_STORE_KEYS.jurors) ?? new Map<string, string>();
        const addedAt = getGenuaryWindowStartIso();
        for (const a of legacyJurorsSet) {
            if (isTezosWalletAddress(a) && !map.has(a)) {
                map.set(a, JSON.stringify({ addedAt }));
            }
        }
        memHashes.set(GENUARY_STORE_KEYS.jurors, map);
    }
    const legacyAudit = memStrings.get(GENUARY_STORE_KEYS.audit);
    if (legacyAudit !== undefined) {
        memStrings.delete(GENUARY_STORE_KEYS.audit);
        const arr = parseMaybeJson(legacyAudit, GENUARY_STORE_KEYS.audit);
        if (Array.isArray(arr)) {
            memLists.set(
                GENUARY_STORE_KEYS.audit,
                arr.map((item) => JSON.stringify(item)),
            );
        }
    }
}

async function ensureMigrated(): Promise<void> {
    const scopeKey = getGenuaryStorePrefix();
    let p = migrationPromises.get(scopeKey);
    if (!p) {
        p = migrateLegacyGenuaryStore().catch((err) => {
            migrationPromises.delete(scopeKey);
            throw err;
        });
        migrationPromises.set(scopeKey, p);
    }
    await p;
}

async function hgetAll(key: string): Promise<Record<string, unknown>> {
    await ensureMigrated();
    const redis = getActiveRedis();
    if (redis) {
        try {
            const raw = await redis.hgetall<Record<string, unknown>>(key);
            if (!raw || !isRecord(raw)) return {};
            const out: Record<string, unknown> = {};
            for (const [f, v] of Object.entries(raw)) {
                out[f] = parseMaybeJson(v, `${key}:${f}`);
            }
            return out;
        } catch (err) {
            wrapRedisError("HGETALL", key, err);
        }
    }
    const map = memHashes.get(key);
    if (!map) return {};
    const out: Record<string, unknown> = {};
    for (const [f, v] of map.entries()) {
        out[f] = parseMaybeJson(v, `${key}:${f}`);
    }
    return out;
}

async function hgetField(key: string, field: string): Promise<unknown> {
    await ensureMigrated();
    const redis = getActiveRedis();
    if (redis) {
        try {
            const raw = await redis.hget<unknown>(key, field);
            if (raw == null) return null;
            return parseMaybeJson(raw, `${key}:${field}`);
        } catch (err) {
            wrapRedisError("HGET", `${key}:${field}`, err);
        }
    }
    const raw = memHashes.get(key)?.get(field);
    return raw === undefined ? null : parseMaybeJson(raw, `${key}:${field}`);
}

async function hgetFieldRaw(key: string, field: string): Promise<string | null> {
    await ensureMigrated();
    const redis = getActiveRedis();
    if (redis) {
        try {
            const raw = await redis.eval<string[], string>(LUA_HGET_RAW, [key], [field]);
            if (typeof raw !== "string" || raw === "") return null;
            return raw.startsWith("RAW:") ? raw.slice(4) : raw;
        } catch (err) {
            wrapRedisError("HGET_RAW", `${key}:${field}`, err);
        }
    }
    const raw = memHashes.get(key)?.get(field);
    return raw === undefined ? null : raw;
}

async function hsetField(key: string, field: string, value: unknown): Promise<void> {
    await ensureMigrated();
    const redis = getActiveRedis();
    const serialized = JSON.stringify(value);
    if (redis) {
        try {
            await redis.hset(key, { [field]: serialized });
            return;
        } catch (err) {
            wrapRedisError("HSET", `${key}:${field}`, err);
        }
    }
    const map = memHashes.get(key) ?? new Map<string, string>();
    map.set(field, serialized);
    memHashes.set(key, map);
}

async function hdelField(key: string, field: string): Promise<void> {
    await ensureMigrated();
    const redis = getActiveRedis();
    if (redis) {
        try {
            await redis.hdel(key, field);
            return;
        } catch (err) {
            wrapRedisError("HDEL", `${key}:${field}`, err);
        }
    }
    memHashes.get(key)?.delete(field);
}

async function hsetFieldCas(
    key: string,
    field: string,
    expectedRaw: string | null,
    nextRaw: string,
): Promise<boolean> {
    await ensureMigrated();
    const redis = getActiveRedis();
    if (redis) {
        try {
            const res = await redis.eval<string[], number>(
                LUA_HSET_CAS,
                [key],
                [field, expectedRaw ?? "", nextRaw],
            );
            return Number(res) === 1;
        } catch (err) {
            wrapRedisError("HSET_CAS", `${key}:${field}`, err);
        }
    }
    const map = memHashes.get(key) ?? new Map<string, string>();
    const current = map.get(field) ?? null;
    if (current !== expectedRaw) return false;
    map.set(field, nextRaw);
    memHashes.set(key, map);
    return true;
}

async function lrangeAll(key: string): Promise<unknown[]> {
    await ensureMigrated();
    const redis = getActiveRedis();
    if (redis) {
        try {
            const res = await redis.lrange<unknown>(key, 0, -1);
            if (!Array.isArray(res)) return [];
            return res.map((item, idx) => parseMaybeJson(item, `${key}[${idx}]`));
        } catch (err) {
            wrapRedisError("LRANGE", key, err);
        }
    }
    return (memLists.get(key) ?? []).map((item, idx) => parseMaybeJson(item, `${key}[${idx}]`));
}

async function lpushValue(key: string, value: unknown): Promise<void> {
    await ensureMigrated();
    const redis = getActiveRedis();
    const serialized = JSON.stringify(value);
    if (redis) {
        try {
            await redis.lpush(key, serialized);
            return;
        } catch (err) {
            wrapRedisError("LPUSH", key, err);
        }
    }
    const list = memLists.get(key) ?? [];
    list.unshift(serialized);
    memLists.set(key, list);
}

/**
 * Executes a public read against the event store, caching the last good value
 * in process memory and falling back to it when `StoreUnavailableError` occurs.
 */
export async function safePublicRead<T>(
    cacheKey: string,
    reader: () => Promise<T>,
    emptyFallback: T,
): Promise<{ data: T; degraded: boolean }> {
    const scopedKey = `${getGenuaryStorePrefix()}${cacheKey}`;
    try {
        const data = await reader();
        lastGoodCache.set(scopedKey, data);
        return { data, degraded: false };
    } catch (err) {
        if (err instanceof StoreUnavailableError) {
            if (lastGoodCache.has(scopedKey)) {
                return { data: lastGoodCache.get(scopedKey) as T, degraded: true };
            }
            return { data: emptyFallback, degraded: true };
        }
        throw err;
    }
}

/**
 * Rehearsal overrides (`GENUARY_REHEARSAL_START` and `GENUARY_REHEARSAL_DATE`)
 * apply in Netlify `deploy-preview` and `branch-deploy` contexts, and in
 * `production` when `NEXT_PUBLIC_TEZOS_NETWORK` is exactly `shadownet`, so the
 * shadownet site and console can host a full rehearsal. Mainnet production,
 * and production with the network unset, always run the real event calendar
 * and clock.
 */
export function isRehearsalAllowed(): boolean {
    const ctx = process.env.GENUARY_DEPLOY_CONTEXT?.trim().toLowerCase();
    if (ctx === "deploy-preview" || ctx === "branch-deploy") return true;
    if (ctx === "production") {
        return process.env.NEXT_PUBLIC_TEZOS_NETWORK?.trim().toLowerCase() === "shadownet";
    }
    return false;
}

/**
 * UTC midnight ISO string of Event Day 1. Reads `GENUARY_REHEARSAL_START` only
 * where `isRehearsalAllowed()` holds; otherwise returns `2027-01-01T00:00:00.000Z`.
 */
export function getGenuaryWindowStartIso(): string {
    if (!isRehearsalAllowed()) return GENUARY_START_ISO;
    const raw = process.env.GENUARY_REHEARSAL_START?.trim();
    if (!raw) return GENUARY_START_ISO;
    return normalizeWindowStartIso(raw);
}

export interface GenuaryRehearsalInfo {
    readonly active: boolean;
    readonly windowStartIso: string;
    readonly startDateIso: string | null;
    readonly fixedDateIso: string | null;
}

export function getGenuaryRehearsalInfo(): GenuaryRehearsalInfo {
    if (!isRehearsalAllowed()) {
        return {
            active: false,
            windowStartIso: GENUARY_START_ISO,
            startDateIso: null,
            fixedDateIso: null,
        };
    }
    const rawStart = process.env.GENUARY_REHEARSAL_START?.trim();
    const rawDate = process.env.GENUARY_REHEARSAL_DATE?.trim();
    const startDateIso =
        rawStart && normalizeWindowStartIso(rawStart) !== GENUARY_START_ISO
            ? normalizeWindowStartIso(rawStart)
            : rawStart && Number.isFinite(Date.parse(rawStart))
              ? normalizeWindowStartIso(rawStart)
              : null;
    const fixedMs = rawDate ? Date.parse(rawDate) : Number.NaN;
    const fixedDateIso = Number.isFinite(fixedMs) ? new Date(fixedMs).toISOString() : null;
    return {
        active: Boolean(startDateIso || fixedDateIso),
        windowStartIso: startDateIso ?? GENUARY_START_ISO,
        startDateIso,
        fixedDateIso,
    };
}

/**
 * Current Genuary UTC clock. Respects server-only `GENUARY_REHEARSAL_DATE`
 * only where `isRehearsalAllowed()` holds.
 */
export function getGenuaryNow(): Date {
    if (isRehearsalAllowed()) {
        const raw = process.env.GENUARY_REHEARSAL_DATE?.trim();
        if (raw) {
            const ms = Date.parse(raw);
            if (Number.isFinite(ms)) return new Date(ms);
        }
    }
    return new Date();
}

/** Number of days revealed (0 before Day 1, 1..31 during window, 31 after). */
export function revealedThroughDay(
    now: Date = getGenuaryNow(),
    windowStartIso: string = getGenuaryWindowStartIso(),
): number {
    const clock = getGenuaryClockState(now.getTime(), windowStartIso);
    if (clock.phase === "before") return 0;
    if (clock.phase === "live") return clock.day;
    return GENUARY_DAYS;
}

/** Seconds remaining until the next UTC midnight (min 1). */
export function secondsUntilNextUtcMidnight(now: Date = getGenuaryNow()): number {
    const nextMidnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
        0,
        0,
        0,
    );
    return Math.max(1, Math.floor((nextMidnight - now.getTime()) / 1000));
}

function parsePromptValue(v: unknown): StoredPrompt | null {
    if (!isRecord(v) || typeof v.title !== "string" || !v.title.trim()) return null;
    const credit = typeof v.credit === "string" && v.credit.trim() ? v.credit.trim() : undefined;
    return credit ? { title: v.title.trim(), credit } : { title: v.title.trim() };
}

export async function getAllPrompts(): Promise<Record<number, StoredPrompt>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.prompts);
    const out: Record<number, StoredPrompt> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        const parsed = day ? parsePromptValue(v) : null;
        if (day && parsed) out[day] = parsed;
    }
    return out;
}

function parseIsoString(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    let iso = trimmed;
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (typeof parsed === "string") iso = parsed;
        } catch {
            return null;
        }
    }
    return Number.isFinite(Date.parse(iso)) ? iso : null;
}

export async function getPromptsPublishedAt(): Promise<string | null> {
    await ensureMigrated();
    const redis = getActiveRedis();
    if (redis) {
        try {
            const raw = await redis.get<unknown>(GENUARY_STORE_KEYS.promptsPublishedAt);
            return parseIsoString(raw);
        } catch (err) {
            wrapRedisError("GET", GENUARY_STORE_KEYS.promptsPublishedAt, err);
        }
    }
    return parseIsoString(memStrings.get(GENUARY_STORE_KEYS.promptsPublishedAt));
}

export async function publishAllPrompts(publishedAtIso?: string): Promise<string> {
    await ensureMigrated();
    const iso = publishedAtIso ?? getGenuaryNow().toISOString();
    const redis = getActiveRedis();
    if (redis) {
        try {
            await redis.set(GENUARY_STORE_KEYS.promptsPublishedAt, iso);
            return iso;
        } catch (err) {
            wrapRedisError("SET", GENUARY_STORE_KEYS.promptsPublishedAt, err);
        }
    }
    memStrings.set(GENUARY_STORE_KEYS.promptsPublishedAt, iso);
    return iso;
}

/**
 * Returns nothing until prompts are published via `genuary27:prompts-published-at`,
 * then returns all 31 prompts at any date. Prompts never leak before publishing.
 */
export async function getRevealedPrompts(_now?: Date): Promise<Record<number, StoredPrompt>> {
    const publishedAt = await getPromptsPublishedAt();
    if (!publishedAt) return {};
    return getAllPrompts();
}

export async function setPrompt(day: number, prompt: StoredPrompt): Promise<void> {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError("Day must be 1..31");
    }
    const title = prompt.title.trim();
    const credit = prompt.credit?.trim();
    if (!title) {
        await hdelField(GENUARY_STORE_KEYS.prompts, String(day));
    } else {
        await hsetField(
            GENUARY_STORE_KEYS.prompts,
            String(day),
            credit ? { title, credit } : { title },
        );
    }
}

function parseDayFreeEntries(v: unknown): StoredDayFreeEntries {
    if (!isRecord(v)) return { entries: [] };
    const list = Array.isArray(v.entries)
        ? v.entries.filter(
              (e): e is StoredFreeEntry =>
                  isRecord(e) &&
                  typeof e.address === "string" &&
                  isTezosWalletAddress(e.address) &&
                  typeof e.workUrl === "string" &&
                  typeof e.receivedAt === "string",
          )
        : [];
    const closedAt = typeof v.closedAt === "string" && v.closedAt ? v.closedAt : undefined;
    return closedAt ? { entries: list, closedAt } : { entries: list };
}

export async function getAllFreeEntries(): Promise<Record<number, StoredDayFreeEntries>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.freeEntries);
    const out: Record<number, StoredDayFreeEntries> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        if (!day || !isRecord(v)) continue;
        out[day] = parseDayFreeEntries(v);
    }
    return out;
}

export async function getDayFreeEntries(day: number): Promise<StoredDayFreeEntries> {
    const raw = await hgetField(GENUARY_STORE_KEYS.freeEntries, String(day));
    return parseDayFreeEntries(raw);
}

export async function setDayFreeEntries(day: number, data: StoredDayFreeEntries): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.freeEntries, String(day), data);
}

/**
 * Atomic read-check-write on a single day's free entries field using
 * compare-and-set with retry on concurrent conflict.
 */
export async function mutateDayFreeEntries<R>(
    day: number,
    mutator: (
        current: StoredDayFreeEntries,
    ) =>
        | Promise<{ next: StoredDayFreeEntries; result: R }>
        | { next: StoredDayFreeEntries; result: R },
    maxRetries = 12,
): Promise<{ before: StoredDayFreeEntries; after: StoredDayFreeEntries; result: R }> {
    const field = String(day);
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        const expectedRaw = await hgetFieldRaw(GENUARY_STORE_KEYS.freeEntries, field);
        const current = expectedRaw
            ? parseDayFreeEntries(
                  parseMaybeJson(expectedRaw, `${GENUARY_STORE_KEYS.freeEntries}:${field}`),
              )
            : { entries: [] };
        const { next, result } = await mutator(current);
        const ok = await hsetFieldCas(
            GENUARY_STORE_KEYS.freeEntries,
            field,
            expectedRaw,
            JSON.stringify(next),
        );
        if (ok) {
            return { before: current, after: next, result };
        }
    }
    throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE);
}

function parseDrawResult(v: unknown): FrozenDrawResult | null {
    if (
        !isRecord(v) ||
        typeof v.digest !== "string" ||
        !isRecord(v.seedBlock) ||
        typeof v.seedBlock.hash !== "string"
    ) {
        return null;
    }
    return v as unknown as FrozenDrawResult;
}

export async function getAllDrawResults(): Promise<Record<number, FrozenDrawResult>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.results);
    const out: Record<number, FrozenDrawResult> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        const parsed = day ? parseDrawResult(v) : null;
        if (day && parsed) out[day] = parsed;
    }
    return out;
}

export async function getDrawResult(day: number): Promise<FrozenDrawResult | null> {
    const raw = await hgetField(GENUARY_STORE_KEYS.results, String(day));
    return parseDrawResult(raw);
}

export async function setDrawResult(day: number, result: FrozenDrawResult): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.results, String(day), result);
}

export async function deleteDrawResult(day: number): Promise<void> {
    await hdelField(GENUARY_STORE_KEYS.results, String(day));
}

function parseBallot(b: unknown): StoredBallot | null {
    if (
        !isRecord(b) ||
        !Array.isArray(b.ranking) ||
        !Array.isArray(b.conflicts) ||
        typeof b.signature !== "string" ||
        typeof b.signedAt !== "string"
    ) {
        return null;
    }
    return {
        ranking: b.ranking.filter((x): x is string => typeof x === "string").slice(0, 3),
        conflicts: b.conflicts.filter((x): x is string => typeof x === "string"),
        signature: b.signature,
        publicKey: typeof b.publicKey === "string" ? b.publicKey : undefined,
        ballotJson: typeof b.ballotJson === "string" ? b.ballotJson : undefined,
        signedMessage: typeof b.signedMessage === "string" ? b.signedMessage : undefined,
        signedAt: b.signedAt,
    };
}

export async function getAwardBallots(
    award: GenuaryAwardId,
): Promise<Record<string, StoredBallot>> {
    const raw = await hgetAll(ballotsKeyForAward(award));
    const clean: Record<string, StoredBallot> = {};
    for (const [juror, b] of Object.entries(raw)) {
        if (!isTezosWalletAddress(juror)) continue;
        const parsed = parseBallot(b);
        if (parsed) clean[juror] = parsed;
    }
    return clean;
}

export async function getAllBallots(): Promise<
    Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>>
> {
    const entries = await Promise.all(
        VALID_AWARDS.map(async (award) => [award, await getAwardBallots(award)] as const),
    );
    const out: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>> = {};
    for (const [award, map] of entries) {
        if (Object.keys(map).length > 0) out[award] = map;
    }
    return out;
}

export async function setBallot(
    award: GenuaryAwardId,
    juror: string,
    ballot: StoredBallot,
): Promise<void> {
    await hsetField(ballotsKeyForAward(award), juror, ballot);
}

export async function getAllForfeits(): Promise<Record<number, StoredForfeit>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.forfeits);
    const out: Record<number, StoredForfeit> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        if (
            !day ||
            !isRecord(v) ||
            typeof v.originalWinner !== "string" ||
            typeof v.amountTez !== "number" ||
            typeof v.reason !== "string" ||
            typeof v.forfeitedAt !== "string" ||
            !isRecord(v.destination)
        ) {
            continue;
        }
        const category = v.category === "ineligible" ? "ineligible" : "unclaimed";
        const dest =
            v.destination.kind === "day" && typeof v.destination.day === "number"
                ? ({ kind: "day", day: v.destination.day } as const)
                : ({ kind: "grand" } as const);
        out[day] = {
            day,
            originalWinner: v.originalWinner,
            amountTez: v.amountTez,
            category,
            reason: v.reason,
            forfeitedAt: v.forfeitedAt,
            destination: dest,
        };
    }
    return out;
}

export async function setForfeit(forfeit: StoredForfeit): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.forfeits, String(forfeit.day), forfeit);
}

export async function getAllPicks(): Promise<Partial<Record<GenuaryAwardId, StoredPick>>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.picks);
    const out: Partial<Record<GenuaryAwardId, StoredPick>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (
            !VALID_AWARD_SET.has(award) ||
            !isRecord(p) ||
            typeof p.announcement !== "string" ||
            typeof p.publishedAt !== "string"
        ) {
            continue;
        }
        const declined = p.declined === true;
        if (!declined && (typeof p.generator !== "string" || typeof p.wallet !== "string")) {
            continue;
        }
        out[award as GenuaryAwardId] = {
            generator: typeof p.generator === "string" ? p.generator : "",
            wallet: typeof p.wallet === "string" ? p.wallet : "",
            creators: Array.isArray(p.creators)
                ? p.creators.filter((c): c is string => typeof c === "string")
                : undefined,
            announcement: p.announcement,
            publishedAt: p.publishedAt,
            ...(declined ? { declined: true } : {}),
            splitWinners: Array.isArray(p.splitWinners)
                ? p.splitWinners.filter(
                      (w): w is { generator: string; wallet: string } =>
                          isRecord(w) &&
                          typeof w.generator === "string" &&
                          typeof w.wallet === "string",
                  )
                : undefined,
        };
    }
    return out;
}

export async function setPick(award: GenuaryAwardId, pick: StoredPick): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.picks, award, pick);
}

export async function getAllPayouts(): Promise<Partial<Record<GenuaryPayoutKey, StoredPayout>>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.payouts);
    const out: Partial<Record<GenuaryPayoutKey, StoredPayout>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (!VALID_PAYOUT_KEY_SET.has(award) || !isRecord(p) || !Array.isArray(p.transfers)) {
            continue;
        }
        const status: PayoutStatus =
            p.status === "awaiting-signature" ||
            p.status === "confirming" ||
            p.status === "paid" ||
            p.status === "needs-review" ||
            p.status === "cancelled"
                ? p.status
                : "paid";
        out[award as GenuaryPayoutKey] = {
            ...(p as unknown as StoredPayout),
            status,
        };
    }
    return out;
}

export async function setPayout(award: GenuaryPayoutKey, payout: StoredPayout): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.payouts, award, payout);
}

export async function getBlocklistAdditions(): Promise<Record<string, StoredBlocklistEntry>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.blocklist);
    const out: Record<string, StoredBlocklistEntry> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (
            !KT1_RE.test(addr) ||
            !isRecord(v) ||
            typeof v.reason !== "string" ||
            typeof v.addedAt !== "string"
        ) {
            continue;
        }
        out[addr] = {
            reason: v.reason,
            addedAt: v.addedAt,
            ...(typeof v.removedAt === "string" && v.removedAt ? { removedAt: v.removedAt } : {}),
            ...(typeof v.removedReason === "string" && v.removedReason
                ? { removedReason: v.removedReason }
                : {}),
        };
    }
    return out;
}

export async function addBlockedGenerator(
    address: string,
    reason: string,
    addedAtIso?: string,
): Promise<void> {
    if (!KT1_RE.test(address)) throw new Error("Invalid generator KT1 address");
    await hsetField(GENUARY_STORE_KEYS.blocklist, address, {
        reason: reason.trim(),
        addedAt: addedAtIso ?? getGenuaryNow().toISOString(),
    });
}

/** Keeps historical record by setting `removedAt` and `removedReason`. */
export async function removeBlockedGenerator(
    address: string,
    removedReason = "Removed",
    removedAtIso?: string,
): Promise<void> {
    const existing = (await getBlocklistAdditions())[address];
    if (!existing) return;
    await hsetField(GENUARY_STORE_KEYS.blocklist, address, {
        ...existing,
        removedAt: removedAtIso ?? getGenuaryNow().toISOString(),
        removedReason: removedReason.trim() || "Removed",
    });
}

/** Published blocklist array (full history) combining static `BLOCKED_GENERATORS` and console records. */
export async function getEffectiveBlocklistEntries(): Promise<EffectiveBlocklistEntry[]> {
    const additions = await getBlocklistAdditions();
    const map = new Map<string, EffectiveBlocklistEntry>();
    for (const addr of BLOCKED_GENERATORS) {
        map.set(addr, {
            address: addr,
            reason: "Aleatory blocklist",
            addedAt: null,
            source: "code",
        });
    }
    for (const [addr, entry] of Object.entries(additions)) {
        map.set(addr, {
            address: addr,
            reason: entry.reason,
            addedAt: entry.addedAt,
            ...(entry.removedAt ? { removedAt: entry.removedAt } : {}),
            ...(entry.removedReason ? { removedReason: entry.removedReason } : {}),
            source: "console",
        });
    }
    return [...map.values()].sort((a, b) => compareAddresses(a.address, b.address));
}

/** Active blocklist set (currently active when `atIso` omitted, or active at `atIso`). */
export async function getEffectiveBlocklist(atIso?: string | null): Promise<ReadonlySet<string>> {
    const entries = await getEffectiveBlocklistEntries();
    return new Set(filterActiveEntriesAt(entries, atIso ?? null));
}

function parseExclusionPeriods(
    v: Record<string, unknown>,
    defaultReason?: string,
): ExclusionPeriod[] {
    if (Array.isArray(v.periods) && v.periods.length > 0) {
        const parsed: ExclusionPeriod[] = [];
        for (const item of v.periods) {
            if (!isRecord(item) || typeof item.addedAt !== "string" || !item.addedAt) continue;
            parsed.push({
                addedAt: item.addedAt,
                ...(typeof item.removedAt === "string" && item.removedAt
                    ? { removedAt: item.removedAt }
                    : {}),
                ...(typeof item.removedReason === "string" && item.removedReason
                    ? { removedReason: item.removedReason }
                    : {}),
                ...(typeof item.reason === "string" && item.reason
                    ? { reason: item.reason }
                    : defaultReason
                      ? { reason: defaultReason }
                      : {}),
            });
        }
        if (parsed.length > 0) return parsed;
    }
    if (typeof v.addedAt === "string" && v.addedAt) {
        return [
            {
                addedAt: v.addedAt,
                ...(typeof v.removedAt === "string" && v.removedAt
                    ? { removedAt: v.removedAt }
                    : {}),
                ...(typeof v.removedReason === "string" && v.removedReason
                    ? { removedReason: v.removedReason }
                    : {}),
                ...(defaultReason ? { reason: defaultReason } : {}),
            },
        ];
    }
    return [];
}

export async function getIneligibleAdditions(): Promise<Record<string, StoredIneligibleEntry>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.ineligible);
    const out: Record<string, StoredIneligibleEntry> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (
            !isTezosWalletAddress(addr) ||
            !isRecord(v) ||
            typeof v.reason !== "string" ||
            typeof v.addedAt !== "string"
        ) {
            continue;
        }
        const periods = parseExclusionPeriods(v, v.reason);
        const latest = periods[periods.length - 1];
        out[addr] = {
            reason: latest?.reason ?? v.reason,
            addedAt: latest?.addedAt ?? v.addedAt,
            ...(latest?.removedAt ? { removedAt: latest.removedAt } : {}),
            ...(latest?.removedReason ? { removedReason: latest.removedReason } : {}),
            periods,
        };
    }
    return out;
}

export async function addIneligibleWallet(
    address: string,
    reason: string,
    addedAtIso?: string,
): Promise<void> {
    if (!isTezosWalletAddress(address)) throw new Error("Invalid Tezos wallet address");
    const cleanReason = reason.trim();
    const ts = addedAtIso ?? getGenuaryNow().toISOString();
    const existing = (await getIneligibleAdditions())[address];
    const prior = existing?.periods ? [...existing.periods] : [];
    const last = prior[prior.length - 1];
    let periods: ExclusionPeriod[];
    if (last && !last.removedAt) {
        periods = [...prior.slice(0, -1), { ...last, reason: cleanReason }];
    } else {
        periods = [...prior, { addedAt: ts, reason: cleanReason }];
    }
    const latest = periods[periods.length - 1];
    await hsetField(GENUARY_STORE_KEYS.ineligible, address, {
        reason: latest.reason ?? cleanReason,
        addedAt: latest.addedAt,
        periods,
    });
}

/** Keeps historical record by setting `removedAt` and `removedReason` on the active period. */
export async function removeIneligibleWallet(
    address: string,
    removedReason = "Removed",
    removedAtIso?: string,
): Promise<void> {
    const existing = (await getIneligibleAdditions())[address];
    if (!existing) return;
    const ts = removedAtIso ?? getGenuaryNow().toISOString();
    const cleanRemovedReason = removedReason.trim() || "Removed";
    const prior = existing.periods
        ? [...existing.periods]
        : [
              {
                  addedAt: existing.addedAt,
                  reason: existing.reason,
                  ...(existing.removedAt ? { removedAt: existing.removedAt } : {}),
                  ...(existing.removedReason ? { removedReason: existing.removedReason } : {}),
              },
          ];
    let closedIdx = -1;
    for (let i = prior.length - 1; i >= 0; i--) {
        if (!prior[i].removedAt) {
            closedIdx = i;
            break;
        }
    }
    if (closedIdx >= 0) {
        prior[closedIdx] = {
            ...prior[closedIdx],
            removedAt: ts,
            removedReason: cleanRemovedReason,
        };
    }
    const latest = prior[prior.length - 1];
    await hsetField(GENUARY_STORE_KEYS.ineligible, address, {
        reason: latest?.reason ?? existing.reason,
        addedAt: latest?.addedAt ?? existing.addedAt,
        removedAt: latest?.removedAt ?? ts,
        removedReason: latest?.removedReason ?? cleanRemovedReason,
        periods: prior,
    });
}

/**
 * Effective ineligible list (full history) = every period from manual console
 * entries plus every period from dated jurors. Both sources are preserved when
 * a wallet appears in both, so it stays excluded whenever either period covers
 * a day's close.
 */
export async function getEffectiveIneligibleEntries(): Promise<EffectiveIneligibleEntry[]> {
    const [manual, jurorEntries] = await Promise.all([getIneligibleAdditions(), getJurorEntries()]);
    const entries: EffectiveIneligibleEntry[] = [];
    for (const [j, entry] of Object.entries(jurorEntries)) {
        const periods =
            entry.periods && entry.periods.length > 0
                ? entry.periods
                : [
                      {
                          addedAt: entry.addedAt,
                          ...(entry.removedAt ? { removedAt: entry.removedAt } : {}),
                          ...(entry.removedReason ? { removedReason: entry.removedReason } : {}),
                      },
                  ];
        for (const p of periods) {
            entries.push({
                address: j,
                reason: "Juror",
                addedAt: p.addedAt,
                ...(p.removedAt ? { removedAt: p.removedAt } : {}),
                ...(p.removedReason ? { removedReason: p.removedReason } : {}),
                source: "juror",
            });
        }
    }
    for (const [addr, entry] of Object.entries(manual)) {
        const periods =
            entry.periods && entry.periods.length > 0
                ? entry.periods
                : [
                      {
                          addedAt: entry.addedAt,
                          reason: entry.reason,
                          ...(entry.removedAt ? { removedAt: entry.removedAt } : {}),
                          ...(entry.removedReason ? { removedReason: entry.removedReason } : {}),
                      },
                  ];
        for (const p of periods) {
            entries.push({
                address: addr,
                reason: p.reason || entry.reason,
                addedAt: p.addedAt,
                ...(p.removedAt ? { removedAt: p.removedAt } : {}),
                ...(p.removedReason ? { removedReason: p.removedReason } : {}),
                source: "console",
            });
        }
    }
    return entries.sort(
        (a, b) =>
            compareAddresses(a.address, b.address) ||
            a.source.localeCompare(b.source) ||
            (a.addedAt ?? "").localeCompare(b.addedAt ?? ""),
    );
}

export async function getEffectiveIneligibleSet(
    atIso?: string | null,
): Promise<ReadonlySet<string>> {
    const entries = await getEffectiveIneligibleEntries();
    return new Set(filterActiveEntriesAt(entries, atIso ?? null));
}

export async function getJurorEntries(): Promise<Record<string, StoredJurorEntry>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.jurors);
    const out: Record<string, StoredJurorEntry> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (!isTezosWalletAddress(addr) || !isRecord(v)) continue;
        const periods = parseExclusionPeriods(v);
        if (periods.length === 0) continue;
        const latest = periods[periods.length - 1];
        out[addr] = {
            addedAt: latest.addedAt,
            ...(latest.removedAt ? { removedAt: latest.removedAt } : {}),
            ...(latest.removedReason ? { removedReason: latest.removedReason } : {}),
            periods,
        };
    }
    return out;
}

export async function getJurors(): Promise<string[]> {
    const entries = await getJurorEntries();
    return Object.entries(entries)
        .filter(([, e]) => !e.removedAt)
        .map(([addr]) => addr)
        .sort(compareAddresses);
}

export async function addJuror(address: string, addedAtIso?: string): Promise<void> {
    if (!isTezosWalletAddress(address)) throw new Error("Invalid Tezos wallet address");
    const ts = addedAtIso ?? getGenuaryNow().toISOString();
    const existing = (await getJurorEntries())[address];
    const prior = existing?.periods ? [...existing.periods] : [];
    const last = prior[prior.length - 1];
    if (last && !last.removedAt) {
        return;
    }
    const periods: ExclusionPeriod[] = [...prior, { addedAt: ts }];
    await hsetField(GENUARY_STORE_KEYS.jurors, address, {
        addedAt: ts,
        periods,
    });
}

export async function removeJuror(
    address: string,
    removedReason = "Removed as juror",
    removedAtIso?: string,
): Promise<void> {
    const existing = (await getJurorEntries())[address];
    if (!existing) return;
    const ts = removedAtIso ?? getGenuaryNow().toISOString();
    const cleanReason = removedReason.trim() || "Removed as juror";
    const prior = existing.periods
        ? [...existing.periods]
        : [
              {
                  addedAt: existing.addedAt,
                  ...(existing.removedAt ? { removedAt: existing.removedAt } : {}),
                  ...(existing.removedReason ? { removedReason: existing.removedReason } : {}),
              },
          ];
    let closedIdx = -1;
    for (let i = prior.length - 1; i >= 0; i--) {
        if (!prior[i].removedAt) {
            closedIdx = i;
            break;
        }
    }
    if (closedIdx >= 0) {
        prior[closedIdx] = {
            ...prior[closedIdx],
            removedAt: ts,
            removedReason: cleanReason,
        };
    }
    const latest = prior[prior.length - 1];
    await hsetField(GENUARY_STORE_KEYS.jurors, address, {
        addedAt: latest?.addedAt ?? existing.addedAt,
        removedAt: latest?.removedAt ?? ts,
        removedReason: latest?.removedReason ?? cleanReason,
        periods: prior,
    });
}

export async function setJurors(jurors: readonly string[]): Promise<string[]> {
    const clean = [...new Set(jurors.map((j) => j.trim()).filter(isTezosWalletAddress))].sort(
        compareAddresses,
    );
    const current = await getJurors();
    for (const addr of current) {
        if (!clean.includes(addr)) await removeJuror(addr);
    }
    for (const addr of clean) {
        if (!current.includes(addr)) await addJuror(addr);
    }
    return clean;
}

export async function getAuditLog(): Promise<AuditLogEntry[]> {
    const raw = await lrangeAll(GENUARY_STORE_KEYS.audit);
    return raw.filter(
        (e): e is AuditLogEntry =>
            isRecord(e) &&
            typeof e.at === "string" &&
            typeof e.actor === "string" &&
            typeof e.action === "string" &&
            typeof e.target === "string",
    );
}

export async function appendAuditLog(
    entry: Omit<AuditLogEntry, "at"> & { at?: string },
): Promise<void> {
    const next: AuditLogEntry = {
        at: entry.at ?? new Date().toISOString(),
        actor: entry.actor,
        action: entry.action,
        target: entry.target,
        before: entry.before ?? null,
        after: entry.after ?? null,
    };
    await lpushValue(GENUARY_STORE_KEYS.audit, next);
}

const PUBLIC_ACTIONS = new Set([
    "blocklist.add",
    "blocklist.remove",
    "ineligible.add",
    "ineligible.remove",
    "day.close",
    "day.reopen",
    "prize.forfeit",
    "pick.publish",
    "pick.decline",
    "payout.record",
    "payout.resolve",
    "prompts.publish",
    "cup.ineligible.add",
    "cup.ineligible.remove",
    "cup.link",
    "cup.unlink",
    "cup.disqualify",
    "cup.reinstate",
    "cup.exclude",
    "cup.restore",
    "cup.finalize",
    "cup.reopen",
    "cup.forfeit",
]);

/** Derives the public `/genuary/changes` log from the append-only audit log, newest first. */
export async function getPublicChangesLog(): Promise<PublicChangeEntry[]> {
    const audit = await getAuditLog();
    const out: PublicChangeEntry[] = [];
    for (const item of audit) {
        if (!PUBLIC_ACTIONS.has(item.action)) continue;
        const after = isRecord(item.after) ? item.after : null;
        if (item.action === "blocklist.add") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            out.push({
                at: item.at,
                action: "blocklist.add",
                target: item.target,
                summary: `Blocked generator ${item.target}`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "blocklist.remove") {
            const reason =
                typeof after?.removedReason === "string"
                    ? after.removedReason
                    : typeof after?.reason === "string"
                      ? after.reason
                      : undefined;
            out.push({
                at: item.at,
                action: "blocklist.remove",
                target: item.target,
                summary: `Unblocked generator ${item.target}`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "ineligible.add") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            out.push({
                at: item.at,
                action: "ineligible.add",
                target: item.target,
                summary: `Marked wallet ${item.target} ineligible`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "ineligible.remove") {
            const reason =
                typeof after?.removedReason === "string"
                    ? after.removedReason
                    : typeof after?.reason === "string"
                      ? after.reason
                      : undefined;
            out.push({
                at: item.at,
                action: "ineligible.remove",
                target: item.target,
                summary: `Removed wallet ${item.target} from ineligible list`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "day.close") {
            const freeCount = typeof after?.freeEntryCount === "number" ? after.freeEntryCount : 0;
            const winner = typeof after?.winner === "string" ? after.winner : null;
            out.push({
                at: item.at,
                action: "day.close",
                target: item.target,
                summary: `Closed ${item.target} (${freeCount} free ${freeCount === 1 ? "entry" : "entries"})`,
                detail: winner
                    ? `Daily draw winner: ${winner}`
                    : "No eligible entrants; prize rolled over.",
            });
        } else if (item.action === "day.reopen") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            out.push({
                at: item.at,
                action: "day.reopen",
                target: item.target,
                summary: `Reopened ${item.target}`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "prize.forfeit") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            const dest = isRecord(after?.destination) ? after.destination : null;
            const destLabel =
                dest?.kind === "day" && typeof dest.day === "number"
                    ? `Day ${dest.day}`
                    : "the grand prize";
            out.push({
                at: item.at,
                action: "prize.forfeit",
                target: item.target,
                summary: `${item.target} prize forfeited; moved to ${destLabel}`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "pick.publish") {
            const generator = typeof after?.generator === "string" ? after.generator : "";
            out.push({
                at: item.at,
                action: "pick.publish",
                target: item.target,
                summary: `Published ${item.target} pick`,
                detail: generator ? `Generator: ${generator}` : undefined,
            });
        } else if (item.action === "pick.decline") {
            const announcement =
                typeof after?.announcement === "string" ? after.announcement : undefined;
            out.push({
                at: item.at,
                action: "pick.decline",
                target: item.target,
                summary: `${item.target} declined by jury`,
                detail: announcement,
            });
        } else if (item.action === "payout.record") {
            const opHash = typeof after?.opHash === "string" ? after.opHash : undefined;
            const transfers = Array.isArray(after?.transfers) ? after.transfers : [];
            const isCup =
                item.target === "Collector's Cup" ||
                item.target === "Collector's Cup (FAFOlab)" ||
                item.target === "cup";
            if (isCup) {
                const firstRecipient =
                    isRecord(transfers[0]) && typeof transfers[0].recipient === "string"
                        ? transfers[0].recipient
                        : "";
                out.push({
                    at: item.at,
                    action: "payout.record",
                    target: item.target,
                    summary: firstRecipient
                        ? `Paid the Collector's Cup to ${firstRecipient}`
                        : "Paid the Collector's Cup",
                    opHash,
                });
            } else {
                const count = transfers.length;
                out.push({
                    at: item.at,
                    action: "payout.record",
                    target: item.target,
                    summary: `Paid ${item.target} (${count} ${count === 1 ? "transfer" : "transfers"})`,
                    opHash,
                });
            }
        } else if (item.action === "payout.resolve") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            const outcome = typeof after?.outcome === "string" ? after.outcome : "resolved";
            out.push({
                at: item.at,
                action: "payout.resolve",
                target: item.target,
                summary: `Resolved ${item.target} payout (${outcome})`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "prompts.publish") {
            out.push({
                at: item.at,
                action: "prompts.publish",
                target: "All 31 prompts",
                summary: "Published all 31 Genuary 2027 prompts",
            });
        } else if (item.action === "cup.ineligible.add") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            out.push({
                at: item.at,
                action: "cup.ineligible.add",
                target: item.target,
                summary: `Marked wallet ${item.target} ineligible for the Collector's Cup`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.ineligible.remove") {
            const reason =
                typeof after?.removedReason === "string"
                    ? after.removedReason
                    : typeof after?.reason === "string"
                      ? after.reason
                      : undefined;
            out.push({
                at: item.at,
                action: "cup.ineligible.remove",
                target: item.target,
                summary: `Removed wallet ${item.target} from the Collector's Cup ineligible list`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.link") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            const a = typeof after?.walletA === "string" ? after.walletA : item.target;
            const b = typeof after?.walletB === "string" ? after.walletB : "";
            out.push({
                at: item.at,
                action: "cup.link",
                target: item.target,
                summary: b
                    ? `Linked wallets ${a} and ${b} for the Collector's Cup`
                    : `Linked wallets ${item.target} for the Collector's Cup`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.unlink") {
            const reason =
                typeof after?.removedReason === "string"
                    ? after.removedReason
                    : typeof after?.reason === "string"
                      ? after.reason
                      : undefined;
            const a = typeof after?.walletA === "string" ? after.walletA : item.target;
            const b = typeof after?.walletB === "string" ? after.walletB : "";
            out.push({
                at: item.at,
                action: "cup.unlink",
                target: item.target,
                summary: b ? `Unlinked wallets ${a} and ${b}` : `Unlinked wallets ${item.target}`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.disqualify") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            out.push({
                at: item.at,
                action: "cup.disqualify",
                target: item.target,
                summary: `Disqualified wallet ${item.target} from the Collector's Cup`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.reinstate") {
            const reason =
                typeof after?.removedReason === "string"
                    ? after.removedReason
                    : typeof after?.reason === "string"
                      ? after.reason
                      : undefined;
            out.push({
                at: item.at,
                action: "cup.reinstate",
                target: item.target,
                summary: `Reinstated wallet ${item.target} in the Collector's Cup`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.exclude") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            const opHash = typeof after?.opHash === "string" ? after.opHash : item.target;
            out.push({
                at: item.at,
                action: "cup.exclude",
                target: item.target,
                summary: `Excluded transaction ${opHash} from the Collector's Cup`,
                detail: reason ? `Reason: ${reason}` : undefined,
                opHash,
            });
        } else if (item.action === "cup.restore") {
            const reason =
                typeof after?.removedReason === "string"
                    ? after.removedReason
                    : typeof after?.reason === "string"
                      ? after.reason
                      : undefined;
            const opHash = typeof after?.opHash === "string" ? after.opHash : item.target;
            out.push({
                at: item.at,
                action: "cup.restore",
                target: item.target,
                summary: `Restored transaction ${opHash} to the Collector's Cup`,
                detail: reason ? `Reason: ${reason}` : undefined,
                opHash,
            });
        } else if (item.action === "cup.finalize") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            out.push({
                at: item.at,
                action: "cup.finalize",
                target: item.target,
                summary: "Finalized the Collector's Cup count",
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.reopen") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            out.push({
                at: item.at,
                action: "cup.reopen",
                target: item.target,
                summary: "Reopened the Collector's Cup count",
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        } else if (item.action === "cup.forfeit") {
            const reason = typeof after?.reason === "string" ? after.reason : undefined;
            const wallet = typeof after?.wallet === "string" ? after.wallet : item.target;
            out.push({
                at: item.at,
                action: "cup.forfeit",
                target: item.target,
                summary: `Passed the Collector's Cup from ${wallet} to the next eligible wallet`,
                detail: reason ? `Reason: ${reason}` : undefined,
            });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Collector's Cup store readers/writers
// ---------------------------------------------------------------------------

/** Returns the Cup payout wallet configured on the site, or from stored Cup metadata. */
export function getCupPayoutWalletEnv(): string {
    const raw = process.env.CUP_PAYOUT_WALLET?.trim() ?? "";
    return isTezosWalletAddress(raw) ? raw : "";
}

function cleanValidatedWallet(raw: unknown): string {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!isTezosWalletAddress(trimmed)) return "";
    return trimmed.replace(/[^A-Za-z0-9]/g, "");
}

export async function getPublishedCupPayoutWallet(): Promise<string> {
    const fromEnv = getCupPayoutWalletEnv();
    if (fromEnv) return fromEnv;
    const [finalResult, storedWallet, payouts] = await Promise.all([
        getCupFinalResult().catch(() => null),
        hgetField(GENUARY_STORE_KEYS.cupResult, "payout-wallet").catch(() => null),
        getAllPayouts().catch(() => ({}) as Partial<Record<GenuaryPayoutKey, StoredPayout>>),
    ]);
    const fromFinal = cleanValidatedWallet(finalResult?.payoutWallet);
    if (fromFinal) return fromFinal;
    const fromStored = cleanValidatedWallet(storedWallet);
    if (fromStored) return fromStored;
    const fromPayout = cleanValidatedWallet(payouts.cup?.payoutWallet);
    if (fromPayout) return fromPayout;
    return "";
}

export async function getCupIneligibleAdditions(): Promise<Record<string, StoredIneligibleEntry>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.cupIneligible);
    const out: Record<string, StoredIneligibleEntry> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (
            !isTezosWalletAddress(addr) ||
            !isRecord(v) ||
            typeof v.reason !== "string" ||
            typeof v.addedAt !== "string"
        ) {
            continue;
        }
        const periods = parseExclusionPeriods(v, v.reason);
        const latest = periods[periods.length - 1];
        out[addr] = {
            reason: latest?.reason ?? v.reason,
            addedAt: latest?.addedAt ?? v.addedAt,
            ...(latest?.removedAt ? { removedAt: latest.removedAt } : {}),
            ...(latest?.removedReason ? { removedReason: latest.removedReason } : {}),
            periods,
        };
    }
    return out;
}

export async function addCupIneligibleWallet(
    address: string,
    reason: string,
    addedAtIso?: string,
): Promise<void> {
    if (!isTezosWalletAddress(address)) throw new Error("Invalid Tezos wallet address");
    const cleanReason = reason.trim();
    const ts = addedAtIso ?? getGenuaryNow().toISOString();
    const existing = (await getCupIneligibleAdditions())[address];
    const prior = existing?.periods ? [...existing.periods] : [];
    const last = prior[prior.length - 1];
    let periods: ExclusionPeriod[];
    if (last && !last.removedAt) {
        periods = [...prior.slice(0, -1), { ...last, reason: cleanReason }];
    } else {
        periods = [...prior, { addedAt: ts, reason: cleanReason }];
    }
    const latest = periods[periods.length - 1];
    await hsetField(GENUARY_STORE_KEYS.cupIneligible, address, {
        reason: latest.reason ?? cleanReason,
        addedAt: latest.addedAt,
        periods,
    });
}

export async function removeCupIneligibleWallet(
    address: string,
    removedReason = "Removed",
    removedAtIso?: string,
): Promise<void> {
    const existing = (await getCupIneligibleAdditions())[address];
    if (!existing) return;
    const ts = removedAtIso ?? getGenuaryNow().toISOString();
    const cleanRemovedReason = removedReason.trim() || "Removed";
    const prior = existing.periods
        ? [...existing.periods]
        : [
              {
                  addedAt: existing.addedAt,
                  reason: existing.reason,
                  ...(existing.removedAt ? { removedAt: existing.removedAt } : {}),
                  ...(existing.removedReason ? { removedReason: existing.removedReason } : {}),
              },
          ];
    let closedIdx = -1;
    for (let i = prior.length - 1; i >= 0; i--) {
        if (!prior[i].removedAt) {
            closedIdx = i;
            break;
        }
    }
    if (closedIdx >= 0) {
        prior[closedIdx] = {
            ...prior[closedIdx],
            removedAt: ts,
            removedReason: cleanRemovedReason,
        };
    }
    const latest = prior[prior.length - 1];
    await hsetField(GENUARY_STORE_KEYS.cupIneligible, address, {
        reason: latest?.reason ?? existing.reason,
        addedAt: latest?.addedAt ?? existing.addedAt,
        removedAt: latest?.removedAt ?? ts,
        removedReason: latest?.removedReason ?? cleanRemovedReason,
        periods: prior,
    });
}

export async function getCupLinks(): Promise<Record<string, StoredCupLink>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.cupLinks);
    const out: Record<string, StoredCupLink> = {};
    for (const [key, v] of Object.entries(raw)) {
        if (
            !isRecord(v) ||
            typeof v.walletA !== "string" ||
            typeof v.walletB !== "string" ||
            typeof v.reason !== "string" ||
            typeof v.addedAt !== "string"
        ) {
            continue;
        }
        out[key] = {
            walletA: v.walletA,
            walletB: v.walletB,
            reason: v.reason,
            addedAt: v.addedAt,
            ...(typeof v.removedAt === "string" ? { removedAt: v.removedAt } : {}),
            ...(typeof v.removedReason === "string" ? { removedReason: v.removedReason } : {}),
        };
    }
    return out;
}

export async function addCupLink(
    walletA: string,
    walletB: string,
    reason: string,
    addedAtIso?: string,
): Promise<StoredCupLink> {
    const pairKey = canonicalWalletPairKey(walletA, walletB);
    const [a, b] = pairKey.split("|");
    const entry: StoredCupLink = {
        walletA: a,
        walletB: b,
        reason: reason.trim(),
        addedAt: addedAtIso ?? getGenuaryNow().toISOString(),
    };
    await hsetField(GENUARY_STORE_KEYS.cupLinks, pairKey, entry);
    return entry;
}

export async function getCupDisqualifications(): Promise<
    Record<string, StoredCupDisqualification>
> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.cupDisqualified);
    const out: Record<string, StoredCupDisqualification> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (
            !isTezosWalletAddress(addr) ||
            !isRecord(v) ||
            typeof v.reason !== "string" ||
            typeof v.addedAt !== "string"
        ) {
            continue;
        }
        out[addr] = {
            address: addr,
            reason: v.reason,
            addedAt: v.addedAt,
            ...(typeof v.removedAt === "string" ? { removedAt: v.removedAt } : {}),
            ...(typeof v.removedReason === "string" ? { removedReason: v.removedReason } : {}),
        };
    }
    return out;
}

export async function getCupExclusions(): Promise<Record<string, StoredCupExclusion>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.cupExcluded);
    const out: Record<string, StoredCupExclusion> = {};
    for (const [key, v] of Object.entries(raw)) {
        if (
            !isRecord(v) ||
            typeof v.opHash !== "string" ||
            typeof v.reason !== "string" ||
            typeof v.addedAt !== "string"
        ) {
            continue;
        }
        const contentIndex =
            typeof v.contentIndex === "number" && Number.isInteger(v.contentIndex)
                ? v.contentIndex
                : null;
        out[key] = {
            key: cupTransactionKey(v.opHash, contentIndex),
            opHash: v.opHash,
            contentIndex,
            reason: v.reason,
            addedAt: v.addedAt,
            ...(typeof v.removedAt === "string" ? { removedAt: v.removedAt } : {}),
            ...(typeof v.removedReason === "string" ? { removedReason: v.removedReason } : {}),
        };
    }
    return out;
}

export async function getCupFinalResult(): Promise<StoredCupFinalResult | null> {
    const raw = await hgetField(GENUARY_STORE_KEYS.cupResult, "final");
    if (!isRecord(raw) || raw.finalized !== true || !Array.isArray(raw.standings)) return null;
    return raw as unknown as StoredCupFinalResult;
}

export async function setCupFinalResult(result: StoredCupFinalResult): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.cupResult, "final", result);
}

export async function deleteCupFinalResult(): Promise<void> {
    await hdelField(GENUARY_STORE_KEYS.cupResult, "final");
}

/**
 * Returns the full set of console inputs that enter the Collector's Cup calculation
 * (used both by the site's live count and published at `/genuary/cup/inputs.json`).
 */
export async function getCupConsoleInputs(): Promise<CupConsoleInputs> {
    const [blocklist, genuaryIneligible, cupIneligibleMap, linksMap, disqualifiedMap, excludedMap] =
        await Promise.all([
            getEffectiveBlocklistEntries(),
            getEffectiveIneligibleEntries(),
            getCupIneligibleAdditions(),
            getCupLinks(),
            getCupDisqualifications(),
            getCupExclusions(),
        ]);

    return {
        blocklist,
        genuaryIneligible: genuaryIneligible.map((e) => ({
            address: e.address,
            reason: e.reason,
            source: e.source,
            addedAt: e.addedAt,
            removedAt: e.removedAt ?? null,
        })),
        cupIneligible: Object.entries(cupIneligibleMap)
            .sort(([a], [b]) => compareAddresses(a, b))
            .map(([address, e]) => ({
                address,
                reason: e.reason,
                source: "cup" as const,
                addedAt: e.addedAt,
                removedAt: e.removedAt ?? null,
                periods: e.periods?.map((p) => ({
                    addedAt: p.addedAt,
                    removedAt: p.removedAt ?? null,
                })),
            })),
        links: Object.values(linksMap).map((l) => ({
            walletA: l.walletA,
            walletB: l.walletB,
            reason: l.reason,
            addedAt: l.addedAt,
            removedAt: l.removedAt ?? null,
        })),
        disqualified: Object.values(disqualifiedMap).map((d) => ({
            address: d.address,
            reason: d.reason,
            addedAt: d.addedAt,
            removedAt: d.removedAt ?? null,
        })),
        excluded: Object.values(excludedMap).map((e) => ({
            opHash: e.opHash,
            contentIndex: e.contentIndex ?? null,
            reason: e.reason,
            addedAt: e.addedAt,
            removedAt: e.removedAt ?? null,
        })),
    };
}
