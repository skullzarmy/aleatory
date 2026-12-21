/**
 * Server-only Genuary 2027 event store for the admin console.
 * Reads and writes the exact same `genuary27:` Redis hashes, set, and list as
 * the public site (`src/lib/genuary-store.ts`), using Upstash's REST API.
 */
import { CODE_BLOCKED_GENERATORS } from "@/lib/blocklist";
import {
    canonicalWalletPairKey,
    cupTransactionKey,
    type CupConsoleInputs,
    type CupFinalResult,
} from "@/lib/genuary-cup-core.mjs";
import themesJson from "./genuary-themes.json";
import {
    GENUARY_START_ISO,
    compareAddresses,
    filterActiveEntriesAt,
    isTezosWalletAddress,
    normalizeWindowStartIso,
    type DrawForfeitRecord,
    type FrozenDrawResult,
    type PayoutTransfer,
} from "@/lib/genuary-draw-core.mjs";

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

export type GenuaryAwardId = "week-1" | "week-2" | "week-3" | "week-4" | "grand";
export type GenuaryPayoutKey = GenuaryAwardId | "cup";

export interface GenuaryAwardSchedule {
    readonly id: GenuaryAwardId;
    readonly label: string;
    readonly startDay: number;
    readonly endDay: number;
    readonly votingStartIso: string;
    readonly votingEndIso: string;
    readonly announceDateLabel: string;
    readonly prizeTez: number;
}

export const GENUARY_AWARDS: readonly GenuaryAwardSchedule[] = [
    {
        id: "week-1",
        label: "Week 1",
        startDay: 1,
        endDay: 7,
        votingStartIso: "2027-01-08T00:00:00Z",
        votingEndIso: "2027-01-11T00:00:00Z",
        announceDateLabel: "January 11",
        prizeTez: 250,
    },
    {
        id: "week-2",
        label: "Week 2",
        startDay: 8,
        endDay: 14,
        votingStartIso: "2027-01-15T00:00:00Z",
        votingEndIso: "2027-01-18T00:00:00Z",
        announceDateLabel: "January 18",
        prizeTez: 250,
    },
    {
        id: "week-3",
        label: "Week 3",
        startDay: 15,
        endDay: 21,
        votingStartIso: "2027-01-22T00:00:00Z",
        votingEndIso: "2027-01-25T00:00:00Z",
        announceDateLabel: "January 25",
        prizeTez: 250,
    },
    {
        id: "week-4",
        label: "Week 4",
        startDay: 22,
        endDay: 31,
        votingStartIso: "2027-02-01T00:00:00Z",
        votingEndIso: "2027-02-04T00:00:00Z",
        announceDateLabel: "February 4",
        prizeTez: 250,
    },
    {
        id: "grand",
        label: "Grand prize",
        startDay: 1,
        endDay: 31,
        votingStartIso: "2027-02-04T00:00:00Z",
        votingEndIso: "2027-02-08T00:00:00Z",
        announceDateLabel: "February 8",
        prizeTez: 1000,
    },
] as const;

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
    /** Whose memory the day's theme honors (Day 1: Piero, whose prompt it is). */
    readonly inMemoryOf?: string;
    /** A second theme that also counts in full for the day. */
    readonly alsoAccepted?: string;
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
    readonly ranking: string[];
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
    "awaiting-signature" | "confirming" | "paid" | "needs-review" | "cancelled";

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

const VALID_AWARDS: readonly GenuaryAwardId[] = ["week-1", "week-2", "week-3", "week-4", "grand"];
const VALID_AWARD_SET = new Set<string>(VALID_AWARDS);
const VALID_PAYOUT_KEYS: readonly GenuaryPayoutKey[] = [...VALID_AWARDS, "cup"];
const VALID_PAYOUT_KEY_SET = new Set<string>(VALID_PAYOUT_KEYS);
const KT1_RE = /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/;

// Process-local fallback for local dev/testing when Upstash Redis is unset.
const memStrings = new Map<string, { value: string; exp?: number }>();
const memHashes = new Map<string, Map<string, string>>();
const memSets = new Map<string, Set<string>>();
const memLists = new Map<string, string[]>();
const migrationPromises = new Map<string, Promise<void>>();

const LUA_HSET_CAS =
    "local cur = redis.call('HGET', KEYS[1], ARGV[1]); if (not cur and ARGV[2] == '') or (cur == ARGV[2]) then redis.call('HSET', KEYS[1], ARGV[1], ARGV[3]); return 1 else return 0 end";

export function requiresPersistentStore(): boolean {
    if (process.env.NEXT_PHASE === "phase-production-build") return false;
    const ctx = process.env.GENUARY_DEPLOY_CONTEXT?.trim().toLowerCase();
    if (ctx === "production" || ctx === "deploy-preview" || ctx === "branch-deploy") return true;
    return process.env.NODE_ENV === "production";
}

export function assertRedisConfigured(): void {
    if (!requiresPersistentStore()) return;
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!url || !token) {
        throw new Error(
            "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production and deploy-preview environments.",
        );
    }
}

function redisConfig(): { url: string; token: string } | null {
    assertRedisConfigured();
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!url || !token) return null;
    return { url: url.replace(/\/+$/, ""), token };
}

async function redisCmd<T = unknown>(cmd: string[]): Promise<T> {
    const cfg = redisConfig();
    if (!cfg) {
        throw new StoreUnavailableError("Redis not configured");
    }
    let res: Response;
    try {
        res = await fetch(cfg.url, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${cfg.token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(cmd),
            cache: "no-store",
            signal: AbortSignal.timeout(8_000),
        });
    } catch (err) {
        throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE, { cause: err });
    }
    if (!res.ok) {
        throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE, {
            cause: new Error(`Redis HTTP ${res.status} on ${cmd[0]}`),
        });
    }
    let body: { result?: T; error?: string };
    try {
        body = (await res.json()) as { result?: T; error?: string };
    } catch (err) {
        throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE, { cause: err });
    }
    if (typeof body.error === "string" && body.error) {
        throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE, {
            cause: new Error(body.error),
        });
    }
    return body.result as T;
}

export async function kvGet(key: string): Promise<unknown> {
    const cfg = redisConfig();
    if (cfg) {
        const result = await redisCmd<unknown>(["GET", key]);
        if (result == null) return null;
        if (typeof result === "string") {
            try {
                return JSON.parse(result);
            } catch {
                return result;
            }
        }
        return result;
    }
    const item = memStrings.get(key);
    if (!item) return null;
    if (item.exp && Date.now() > item.exp) {
        memStrings.delete(key);
        return null;
    }
    try {
        return JSON.parse(item.value);
    } catch {
        return item.value;
    }
}

export async function kvSet(key: string, value: unknown, ttlSec?: number): Promise<void> {
    const cfg = redisConfig();
    const serialized = JSON.stringify(value);
    if (cfg) {
        const cmd = ttlSec
            ? ["SET", key, serialized, "EX", String(ttlSec)]
            : ["SET", key, serialized];
        await redisCmd(cmd);
        return;
    }
    memStrings.set(key, {
        value: serialized,
        exp: ttlSec ? Date.now() + ttlSec * 1000 : undefined,
    });
}

export async function kvDel(key: string): Promise<void> {
    const cfg = redisConfig();
    if (cfg) {
        await redisCmd(["DEL", key]);
        return;
    }
    memStrings.delete(key);
}

let themesPublishedOverride: boolean | null = null;

/** Test hook to override the `published` flag from `genuary-themes.json`. */
export function setThemesPublishedForTesting(published: boolean | null): void {
    themesPublishedOverride = published;
}

export function resetAdminStoreForTesting() {
    memStrings.clear();
    memHashes.clear();
    memSets.clear();
    memLists.clear();
    migrationPromises.clear();
    themesPublishedOverride = null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseDayKey(raw: string): number | null {
    if (!/^\d{1,2}$/.test(raw)) return null;
    const n = Number.parseInt(raw, 10);
    return n >= 1 && n <= 31 ? n : null;
}

function parseJsonSafe(raw: unknown): unknown {
    if (typeof raw !== "string") return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

/**
 * Migrates any legacy single-key JSON strings into per-field hashes, sets, and lists.
 */
export async function migrateLegacyAdminStore(): Promise<void> {
    const cfg = redisConfig();
    const hashKeys = [
        GENUARY_STORE_KEYS.freeEntries,
        GENUARY_STORE_KEYS.results,
        GENUARY_STORE_KEYS.picks,
        GENUARY_STORE_KEYS.payouts,
        GENUARY_STORE_KEYS.blocklist,
        GENUARY_STORE_KEYS.ineligible,
    ];

    if (cfg) {
        for (const key of hashKeys) {
            const t = await redisCmd<string>(["TYPE", key]);
            if (t !== "string") continue;
            const raw = await redisCmd<unknown>(["GET", key]);
            await redisCmd(["DEL", key]);
            const obj = parseJsonSafe(raw);
            if (isRecord(obj)) {
                for (const [f, v] of Object.entries(obj)) {
                    await redisCmd(["HSET", key, f, JSON.stringify(v)]);
                }
            }
        }
        if ((await redisCmd<string>(["TYPE", GENUARY_STORE_KEYS.legacyBallots])) === "string") {
            const raw = await redisCmd<unknown>(["GET", GENUARY_STORE_KEYS.legacyBallots]);
            const obj = parseJsonSafe(raw);
            if (isRecord(obj)) {
                for (const [award, byJuror] of Object.entries(obj)) {
                    if (!VALID_AWARD_SET.has(award) || !isRecord(byJuror)) continue;
                    const key = ballotsKeyForAward(award as GenuaryAwardId);
                    for (const [juror, ballot] of Object.entries(byJuror)) {
                        await redisCmd(["HSET", key, juror, JSON.stringify(ballot)]);
                    }
                }
            }
            await redisCmd(["DEL", GENUARY_STORE_KEYS.legacyBallots]);
        }
        const jurorsType = await redisCmd<string>(["TYPE", GENUARY_STORE_KEYS.jurors]);
        if (jurorsType === "string") {
            const raw = await redisCmd<unknown>(["GET", GENUARY_STORE_KEYS.jurors]);
            const arr = parseJsonSafe(raw);
            await redisCmd(["DEL", GENUARY_STORE_KEYS.jurors]);
            if (Array.isArray(arr)) {
                const addedAt = getGenuaryWindowStartIso();
                for (const a of arr) {
                    if (isTezosWalletAddress(a)) {
                        await redisCmd([
                            "HSET",
                            GENUARY_STORE_KEYS.jurors,
                            a,
                            JSON.stringify({ addedAt }),
                        ]);
                    }
                }
            }
        } else if (jurorsType === "set") {
            const members = await redisCmd<unknown>(["SMEMBERS", GENUARY_STORE_KEYS.jurors]);
            await redisCmd(["DEL", GENUARY_STORE_KEYS.jurors]);
            if (Array.isArray(members)) {
                const addedAt = getGenuaryWindowStartIso();
                for (const a of members) {
                    if (isTezosWalletAddress(a)) {
                        await redisCmd([
                            "HSET",
                            GENUARY_STORE_KEYS.jurors,
                            a,
                            JSON.stringify({ addedAt }),
                        ]);
                    }
                }
            }
        }
        if ((await redisCmd<string>(["TYPE", GENUARY_STORE_KEYS.audit])) === "string") {
            const raw = await redisCmd<unknown>(["GET", GENUARY_STORE_KEYS.audit]);
            const arr = parseJsonSafe(raw);
            await redisCmd(["DEL", GENUARY_STORE_KEYS.audit]);
            if (Array.isArray(arr)) {
                for (let i = arr.length - 1; i >= 0; i--) {
                    await redisCmd(["LPUSH", GENUARY_STORE_KEYS.audit, JSON.stringify(arr[i])]);
                }
            }
        }
        return;
    }

    // Memory fallback migration.
    for (const key of hashKeys) {
        const item = memStrings.get(key);
        if (!item) continue;
        memStrings.delete(key);
        const obj = parseJsonSafe(item.value);
        if (isRecord(obj)) {
            const map = memHashes.get(key) ?? new Map<string, string>();
            for (const [f, v] of Object.entries(obj)) {
                map.set(f, JSON.stringify(v));
            }
            memHashes.set(key, map);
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
}

async function ensureMigrated(): Promise<void> {
    const scopeKey = getGenuaryStorePrefix();
    let p = migrationPromises.get(scopeKey);
    if (!p) {
        p = migrateLegacyAdminStore().catch((err) => {
            migrationPromises.delete(scopeKey);
            throw err;
        });
        migrationPromises.set(scopeKey, p);
    }
    await p;
}

async function hgetAll(key: string): Promise<Record<string, unknown>> {
    await ensureMigrated();
    const cfg = redisConfig();
    if (cfg) {
        const res = await redisCmd<unknown>(["HGETALL", key]);
        const out: Record<string, unknown> = {};
        if (Array.isArray(res)) {
            for (let i = 0; i + 1 < res.length; i += 2) {
                const f = String(res[i]);
                out[f] = parseJsonSafe(res[i + 1]);
            }
            return out;
        }
        if (isRecord(res)) {
            for (const [f, v] of Object.entries(res)) {
                out[f] = parseJsonSafe(v);
            }
        }
        return out;
    }
    const map = memHashes.get(key);
    if (!map) return {};
    const out: Record<string, unknown> = {};
    for (const [f, v] of map.entries()) {
        out[f] = parseJsonSafe(v);
    }
    return out;
}

async function hgetFieldRaw(key: string, field: string): Promise<string | null> {
    await ensureMigrated();
    const cfg = redisConfig();
    if (cfg) {
        const res = await redisCmd<string | null>(["HGET", key, field]);
        return typeof res === "string" ? res : null;
    }
    return memHashes.get(key)?.get(field) ?? null;
}

async function hsetField(key: string, field: string, value: unknown): Promise<void> {
    await ensureMigrated();
    const cfg = redisConfig();
    const serialized = JSON.stringify(value);
    if (cfg) {
        await redisCmd(["HSET", key, field, serialized]);
        return;
    }
    const map = memHashes.get(key) ?? new Map<string, string>();
    map.set(field, serialized);
    memHashes.set(key, map);
}

async function hdelField(key: string, field: string): Promise<void> {
    await ensureMigrated();
    const cfg = redisConfig();
    if (cfg) {
        await redisCmd(["HDEL", key, field]);
        return;
    }
    memHashes.get(key)?.delete(field);
}

async function hsetFieldNx(key: string, field: string, value: unknown): Promise<boolean> {
    await ensureMigrated();
    const cfg = redisConfig();
    const serialized = JSON.stringify(value);
    if (cfg) {
        const res = await redisCmd<number>(["HSETNX", key, field, serialized]);
        return Number(res) === 1;
    }
    const map = memHashes.get(key) ?? new Map<string, string>();
    if (map.has(field)) return false;
    map.set(field, serialized);
    memHashes.set(key, map);
    return true;
}

async function hsetFieldCas(
    key: string,
    field: string,
    expectedRaw: string | null,
    nextRaw: string,
): Promise<boolean> {
    await ensureMigrated();
    const cfg = redisConfig();
    if (cfg) {
        const res = await redisCmd<number>([
            "EVAL",
            LUA_HSET_CAS,
            "1",
            key,
            field,
            expectedRaw ?? "",
            nextRaw,
        ]);
        return Number(res) === 1;
    }
    const map = memHashes.get(key) ?? new Map<string, string>();
    const current = map.get(field) ?? null;
    if (current !== expectedRaw) return false;
    map.set(field, nextRaw);
    memHashes.set(key, map);
    return true;
}

/**
 * Rehearsal overrides (`GENUARY_REHEARSAL_START` and `GENUARY_REHEARSAL_DATE`)
 * apply only when `NEXT_PUBLIC_TEZOS_NETWORK` is exactly `shadownet`, in the
 * Netlify `production`, `deploy-preview` and `branch-deploy` contexts, so the
 * shadownet site and console host the rehearsal. Mainnet builds in every
 * context, and builds with the network unset, always run the real event
 * calendar and clock.
 */
export function isRehearsalAllowed(): boolean {
    if (process.env.NEXT_PUBLIC_TEZOS_NETWORK?.trim().toLowerCase() !== "shadownet") return false;
    const ctx = process.env.GENUARY_DEPLOY_CONTEXT?.trim().toLowerCase();
    return ctx === "production" || ctx === "deploy-preview" || ctx === "branch-deploy";
}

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
        rawStart && Number.isFinite(Date.parse(rawStart))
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

export function getGenuaryAwardsForWindow(
    windowStartIso: string = getGenuaryWindowStartIso(),
): readonly GenuaryAwardSchedule[] {
    const startMs = Date.parse(normalizeWindowStartIso(windowStartIso));
    const deltaMs = startMs - Date.parse(GENUARY_START_ISO);
    if (deltaMs === 0) return GENUARY_AWARDS;
    const months = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    return GENUARY_AWARDS.map((a) => {
        const vs = new Date(Date.parse(a.votingStartIso) + deltaMs);
        const ve = new Date(Date.parse(a.votingEndIso) + deltaMs);
        return {
            ...a,
            votingStartIso: vs.toISOString(),
            votingEndIso: ve.toISOString(),
            announceDateLabel: `${months[ve.getUTCMonth()]} ${ve.getUTCDate()}`,
        };
    });
}

export interface PayoutWalletConfig {
    readonly address: string;
    readonly source: "env" | "admin" | "none";
    readonly error: string | null;
}

/**
 * Resolves the configured Genuary payout wallet (`GENUARY_PAYOUT_WALLET`),
 * falling back to `ALEATORY_ADMIN_ADDRESS` only when `GENUARY_PAYOUT_WALLET`
 * is unset. If `GENUARY_PAYOUT_WALLET` is set to an invalid value, returns an
 * error and an empty address so a typo never falls back to the admin wallet.
 */
export function getPayoutWalletConfig(): PayoutWalletConfig {
    const configured = process.env.GENUARY_PAYOUT_WALLET?.trim() ?? "";
    if (configured) {
        if (isTezosWalletAddress(configured)) {
            return { address: configured, source: "env", error: null };
        }
        return {
            address: "",
            source: "env",
            error: `GENUARY_PAYOUT_WALLET ("${configured}") is not a valid Tezos wallet address. Fix the environment variable before preparing or recording payouts.`,
        };
    }
    const admin = process.env.ALEATORY_ADMIN_ADDRESS?.trim() ?? "";
    if (admin && isTezosWalletAddress(admin)) {
        return { address: admin, source: "admin", error: null };
    }
    return { address: "", source: "none", error: null };
}

/**
 * Configured Genuary payout wallet (`GENUARY_PAYOUT_WALLET`), falling back to
 * `ALEATORY_ADMIN_ADDRESS` when unset. Returns `""` when `GENUARY_PAYOUT_WALLET`
 * is set to an invalid address.
 */
export function getPayoutWalletAddress(): string {
    return getPayoutWalletConfig().address;
}

/**
 * Resolves the configured Collector's Cup payout wallet (`CUP_PAYOUT_WALLET`),
 * falling back to `ALEATORY_ADMIN_ADDRESS` only when `CUP_PAYOUT_WALLET` is
 * unset. Never falls back to `GENUARY_PAYOUT_WALLET` (the Art on Tezos pool),
 * and errors clearly when `CUP_PAYOUT_WALLET` is invalid.
 */
export function getCupPayoutWalletConfig(): PayoutWalletConfig {
    const configured = process.env.CUP_PAYOUT_WALLET?.trim() ?? "";
    if (configured) {
        if (isTezosWalletAddress(configured)) {
            return { address: configured, source: "env", error: null };
        }
        return {
            address: "",
            source: "env",
            error: `CUP_PAYOUT_WALLET ("${configured}") is not a valid Tezos wallet address. Fix the environment variable before preparing or recording Collector's Cup payouts.`,
        };
    }
    const admin = process.env.ALEATORY_ADMIN_ADDRESS?.trim() ?? "";
    if (admin && isTezosWalletAddress(admin)) {
        return { address: admin, source: "admin", error: null };
    }
    return { address: "", source: "none", error: null };
}

export function getCupPayoutWalletAddress(): string {
    return getCupPayoutWalletConfig().address;
}

export async function revalidatePublicGenuary(): Promise<void> {
    const siteUrl = process.env.ALEATORY_SITE_URL?.trim().replace(/\/+$/, "");
    const token = process.env.REVALIDATE_TOKEN?.trim();
    if (!siteUrl || !token) return;
    await fetch(`${siteUrl}/api/revalidate`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ tags: ["genuary"] }),
        signal: AbortSignal.timeout(5_000),
    }).catch(() => {});
}

function parsePromptValue(v: unknown): StoredPrompt | null {
    if (!isRecord(v) || typeof v.title !== "string" || !v.title.trim()) return null;
    const credit = typeof v.credit === "string" && v.credit.trim() ? v.credit.trim() : undefined;
    const inMemoryOf =
        typeof v.inMemoryOf === "string" && v.inMemoryOf.trim() ? v.inMemoryOf.trim() : undefined;
    const alsoAccepted =
        typeof v.alsoAccepted === "string" && v.alsoAccepted.trim()
            ? v.alsoAccepted.trim()
            : undefined;
    return {
        title: v.title.trim(),
        ...(credit ? { credit } : {}),
        ...(inMemoryOf ? { inMemoryOf } : {}),
        ...(alsoAccepted ? { alsoAccepted } : {}),
    };
}

function readThemesFromFile(): Record<number, StoredPrompt> {
    const out: Record<number, StoredPrompt> = {};
    const days = Array.isArray(themesJson.days) ? themesJson.days : [];
    for (const item of days) {
        if (!isRecord(item)) continue;
        const day = parseDayKey(String(item.day));
        const parsed = day ? parsePromptValue(item) : null;
        if (day && parsed) out[day] = parsed;
    }
    return out;
}

export function getThemesPublished(): boolean {
    return themesPublishedOverride ?? Boolean(themesJson.published);
}

export async function getAllPrompts(): Promise<Record<number, StoredPrompt>> {
    return readThemesFromFile();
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

export async function saveDayFreeEntries(
    day: number,
    data: StoredDayFreeEntries,
): Promise<Record<number, StoredDayFreeEntries>> {
    await hsetField(GENUARY_STORE_KEYS.freeEntries, String(day), data);
    return getAllFreeEntries();
}

/**
 * Atomic compare-and-set update for one day's free entries field, retrying on
 * concurrent conflicts so two simultaneous edits both land.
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
            ? parseDayFreeEntries(parseJsonSafe(expectedRaw))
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

function isValidRolledTo(v: unknown): boolean {
    if (!isRecord(v) || typeof v.amountTez !== "number" || !Number.isFinite(v.amountTez)) {
        return false;
    }
    if (v.amountTez < 0) return false;
    if (v.kind === "grand") return true;
    return (
        v.kind === "day" &&
        typeof v.day === "number" &&
        Number.isInteger(v.day) &&
        v.day >= 1 &&
        v.day <= 31
    );
}

function parseDrawResult(v: unknown): FrozenDrawResult | null {
    if (
        !isRecord(v) ||
        typeof v.day !== "number" ||
        !Number.isInteger(v.day) ||
        v.day < 1 ||
        v.day > 31
    ) {
        return null;
    }
    const hasWinner = typeof v.winner === "string" && isTezosWalletAddress(v.winner);
    const isRollover = v.winner === null && isValidRolledTo(v.rolledTo);
    if (!hasWinner && !isRollover) {
        return null;
    }
    const { seedBlock: _seedBlock, digest: _digest, index: _index, ...rest } = v;
    return rest as unknown as FrozenDrawResult;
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

export async function saveDrawResult(day: number, result: FrozenDrawResult): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.results, String(day), result);
}

/** Saves a frozen draw result only if no result exists for `day` (HSETNX). */
export async function saveDrawResultIfAbsent(
    day: number,
    result: FrozenDrawResult,
): Promise<boolean> {
    return hsetFieldNx(GENUARY_STORE_KEYS.results, String(day), result);
}

export async function deleteDrawResult(day: number): Promise<void> {
    await hdelField(GENUARY_STORE_KEYS.results, String(day));
}

export async function getAwardBallots(
    award: GenuaryAwardId,
): Promise<Record<string, StoredBallot>> {
    const raw = await hgetAll(ballotsKeyForAward(award));
    const clean: Record<string, StoredBallot> = {};
    for (const [juror, b] of Object.entries(raw)) {
        if (!isTezosWalletAddress(juror) || !isRecord(b)) continue;
        clean[juror] = b as unknown as StoredBallot;
    }
    return clean;
}

export async function getAllBallots(): Promise<
    Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>>
> {
    const pairs = await Promise.all(
        VALID_AWARDS.map(async (award) => [award, await getAwardBallots(award)] as const),
    );
    const out: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>> = {};
    for (const [award, map] of pairs) {
        if (Object.keys(map).length > 0) out[award] = map;
    }
    return out;
}

export async function saveBallot(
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

export async function saveForfeit(forfeit: StoredForfeit): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.forfeits, String(forfeit.day), forfeit);
}

export async function getAllPicks(): Promise<Partial<Record<GenuaryAwardId, StoredPick>>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.picks);
    const out: Partial<Record<GenuaryAwardId, StoredPick>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (!VALID_AWARD_SET.has(award) || !isRecord(p)) continue;
        out[award as GenuaryAwardId] = p as unknown as StoredPick;
    }
    return out;
}

export async function savePick(award: GenuaryAwardId, pick: StoredPick): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.picks, award, pick);
}

export async function getAllPayouts(): Promise<Partial<Record<GenuaryPayoutKey, StoredPayout>>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.payouts);
    const out: Partial<Record<GenuaryPayoutKey, StoredPayout>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (!VALID_PAYOUT_KEY_SET.has(award) || !isRecord(p) || !Array.isArray(p.transfers))
            continue;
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

export async function savePayout(award: GenuaryPayoutKey, payout: StoredPayout): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.payouts, award, payout);
}

/**
 * Atomic CAS update on a single award's payout record so two concurrent
 * `prepare` calls cannot both claim the same award.
 */
export async function mutatePayout<R>(
    award: GenuaryPayoutKey,
    mutator: (
        current: StoredPayout | null,
    ) => Promise<{ next: StoredPayout; result: R }> | { next: StoredPayout; result: R },
    maxRetries = 8,
): Promise<{ before: StoredPayout | null; after: StoredPayout; result: R }> {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        const expectedRaw = await hgetFieldRaw(GENUARY_STORE_KEYS.payouts, award);
        const parsed = expectedRaw ? parseJsonSafe(expectedRaw) : null;
        const current =
            isRecord(parsed) && Array.isArray(parsed.transfers)
                ? ({
                      ...(parsed as unknown as StoredPayout),
                      status:
                          parsed.status === "awaiting-signature" ||
                          parsed.status === "confirming" ||
                          parsed.status === "paid" ||
                          parsed.status === "needs-review" ||
                          parsed.status === "cancelled"
                              ? parsed.status
                              : "paid",
                  } as StoredPayout)
                : null;
        const { next, result } = await mutator(current);
        const ok = await hsetFieldCas(
            GENUARY_STORE_KEYS.payouts,
            award,
            expectedRaw,
            JSON.stringify(next),
        );
        if (ok) {
            return { before: current, after: next, result };
        }
    }
    throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE);
}

export async function deletePayout(award: GenuaryPayoutKey): Promise<void> {
    await hdelField(GENUARY_STORE_KEYS.payouts, award);
}

export async function getBlocklistAdditions(): Promise<Record<string, StoredBlocklistEntry>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.blocklist);
    const out: Record<string, StoredBlocklistEntry> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (!KT1_RE.test(addr) || !isRecord(v) || typeof v.reason !== "string") continue;
        out[addr] = {
            reason: v.reason,
            addedAt: String(v.addedAt ?? ""),
            ...(typeof v.removedAt === "string" && v.removedAt ? { removedAt: v.removedAt } : {}),
            ...(typeof v.removedReason === "string" && v.removedReason
                ? { removedReason: v.removedReason }
                : {}),
        };
    }
    return out;
}

export async function saveBlocklistAddition(
    address: string,
    reason: string,
    addedAtIso?: string,
): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.blocklist, address, {
        reason: reason.trim(),
        addedAt: addedAtIso ?? getGenuaryNow().toISOString(),
    });
}

/** Keeps historical record by setting `removedAt` and `removedReason`. */
export async function markBlocklistRemoved(
    address: string,
    removedReason: string,
    removedAtIso?: string,
): Promise<StoredBlocklistEntry | null> {
    const existing = (await getBlocklistAdditions())[address];
    if (!existing) return null;
    const updated: StoredBlocklistEntry = {
        ...existing,
        removedAt: removedAtIso ?? getGenuaryNow().toISOString(),
        removedReason: removedReason.trim() || "Removed",
    };
    await hsetField(GENUARY_STORE_KEYS.blocklist, address, updated);
    return updated;
}

export async function deleteBlocklistAddition(
    address: string,
    removedReason = "Removed",
): Promise<void> {
    await markBlocklistRemoved(address, removedReason);
}

export async function getEffectiveBlocklistEntries(): Promise<EffectiveBlocklistEntry[]> {
    const additions = await getBlocklistAdditions();
    const map = new Map<string, EffectiveBlocklistEntry>();
    for (const addr of CODE_BLOCKED_GENERATORS) {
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

export async function getEffectiveBlocklistSet(
    atIso?: string | null,
): Promise<ReadonlySet<string>> {
    const list = await getEffectiveBlocklistEntries();
    return new Set(filterActiveEntriesAt(list, atIso ?? null));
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
        if (!isTezosWalletAddress(addr) || !isRecord(v) || typeof v.reason !== "string") continue;
        const periods = parseExclusionPeriods(v, v.reason);
        const latest = periods[periods.length - 1];
        out[addr] = {
            reason: latest?.reason ?? v.reason,
            addedAt: latest?.addedAt ?? String(v.addedAt ?? ""),
            ...(latest?.removedAt ? { removedAt: latest.removedAt } : {}),
            ...(latest?.removedReason ? { removedReason: latest.removedReason } : {}),
            periods,
        };
    }
    return out;
}

export async function saveIneligibleAddition(
    address: string,
    reason: string,
    addedAtIso?: string,
): Promise<void> {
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
export async function markIneligibleRemoved(
    address: string,
    removedReason: string,
    removedAtIso?: string,
): Promise<StoredIneligibleEntry | null> {
    const existing = (await getIneligibleAdditions())[address];
    if (!existing) return null;
    const ts = removedAtIso ?? getGenuaryNow().toISOString();
    const cleanReason = removedReason.trim() || "Removed";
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
            removedReason: cleanReason,
        };
    }
    const latest = prior[prior.length - 1];
    const updated: StoredIneligibleEntry = {
        reason: latest?.reason ?? existing.reason,
        addedAt: latest?.addedAt ?? existing.addedAt,
        removedAt: latest?.removedAt ?? ts,
        removedReason: latest?.removedReason ?? cleanReason,
        periods: prior,
    };
    await hsetField(GENUARY_STORE_KEYS.ineligible, address, updated);
    return updated;
}

export async function deleteIneligibleAddition(
    address: string,
    removedReason = "Removed",
): Promise<void> {
    await markIneligibleRemoved(address, removedReason);
}

/**
 * Full history of exclusion periods across both jurors and console ineligible
 * wallets. Both sources are kept when a wallet appears in both, and every
 * historical period is emitted so past closed days always reproduce.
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
        // A juror is out of every daily draw of the event, whenever they were added:
        // their first period counts from the window start.
        const windowStartIso = getGenuaryWindowStartIso();
        for (const [i, p] of periods.entries()) {
            const addedAt =
                i === 0 && Date.parse(p.addedAt) > Date.parse(windowStartIso)
                    ? windowStartIso
                    : p.addedAt;
            entries.push({
                address: j,
                reason: "Juror",
                addedAt,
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

export async function saveJurors(jurors: readonly string[]): Promise<string[]> {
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
    await ensureMigrated();
    const cfg = redisConfig();
    let items: unknown[];
    if (cfg) {
        const res = await redisCmd<unknown>(["LRANGE", GENUARY_STORE_KEYS.audit, "0", "-1"]);
        items = Array.isArray(res) ? res.map((x) => parseJsonSafe(x)) : [];
    } else {
        items = (memLists.get(GENUARY_STORE_KEYS.audit) ?? []).map((x) => parseJsonSafe(x));
    }
    return items.filter(
        (e): e is AuditLogEntry =>
            isRecord(e) &&
            typeof e.at === "string" &&
            typeof e.actor === "string" &&
            typeof e.action === "string" &&
            typeof e.target === "string",
    );
}

export async function appendAuditLog(entry: Omit<AuditLogEntry, "at">): Promise<void> {
    await ensureMigrated();
    const next: AuditLogEntry = {
        at: new Date().toISOString(),
        actor: entry.actor,
        action: entry.action,
        target: entry.target,
        before: entry.before ?? null,
        after: entry.after ?? null,
    };
    const serialized = JSON.stringify(next);
    const cfg = redisConfig();
    if (cfg) {
        await redisCmd(["LPUSH", GENUARY_STORE_KEYS.audit, serialized]);
        return;
    }
    const list = memLists.get(GENUARY_STORE_KEYS.audit) ?? [];
    list.unshift(serialized);
    memLists.set(GENUARY_STORE_KEYS.audit, list);
}

// ---------------------------------------------------------------------------
// Collector's Cup store operations
// ---------------------------------------------------------------------------

/** Persists the active Cup payout wallet address in Redis so the public site can display it. */
export async function syncPublishedCupPayoutWallet(): Promise<void> {
    const addr = getCupPayoutWalletAddress();
    if (!addr) return;
    await hsetField(GENUARY_STORE_KEYS.cupResult, "payout-wallet", addr);
}

export async function getCupIneligibleAdditions(): Promise<Record<string, StoredIneligibleEntry>> {
    const raw = await hgetAll(GENUARY_STORE_KEYS.cupIneligible);
    const out: Record<string, StoredIneligibleEntry> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (!isTezosWalletAddress(addr) || !isRecord(v) || typeof v.reason !== "string") continue;
        const periods = parseExclusionPeriods(v, v.reason);
        const latest = periods[periods.length - 1];
        out[addr] = {
            reason: latest?.reason ?? v.reason,
            addedAt: latest?.addedAt ?? String(v.addedAt ?? ""),
            ...(latest?.removedAt ? { removedAt: latest.removedAt } : {}),
            ...(latest?.removedReason ? { removedReason: latest.removedReason } : {}),
            periods,
        };
    }
    return out;
}

export async function saveCupIneligibleAddition(
    address: string,
    reason: string,
    addedAtIso?: string,
): Promise<StoredIneligibleEntry> {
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
    const entry: StoredIneligibleEntry = {
        reason: latest.reason ?? cleanReason,
        addedAt: latest.addedAt,
        periods,
    };
    await hsetField(GENUARY_STORE_KEYS.cupIneligible, address, entry);
    return entry;
}

export async function markCupIneligibleRemoved(
    address: string,
    removedReason: string,
    removedAtIso?: string,
): Promise<StoredIneligibleEntry | null> {
    const existing = (await getCupIneligibleAdditions())[address];
    if (!existing) return null;
    const ts = removedAtIso ?? getGenuaryNow().toISOString();
    const cleanReason = removedReason.trim() || "Removed";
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
            removedReason: cleanReason,
        };
    }
    const latest = prior[prior.length - 1];
    const updated: StoredIneligibleEntry = {
        reason: latest?.reason ?? existing.reason,
        addedAt: latest?.addedAt ?? existing.addedAt,
        removedAt: latest?.removedAt ?? ts,
        removedReason: latest?.removedReason ?? cleanReason,
        periods: prior,
    };
    await hsetField(GENUARY_STORE_KEYS.cupIneligible, address, updated);
    return updated;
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

export async function saveCupLink(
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

export async function markCupLinkRemoved(
    walletA: string,
    walletB: string,
    removedReason: string,
    removedAtIso?: string,
): Promise<StoredCupLink | null> {
    const pairKey = canonicalWalletPairKey(walletA, walletB);
    const existing = (await getCupLinks())[pairKey];
    if (!existing) return null;
    const updated: StoredCupLink = {
        ...existing,
        removedAt: removedAtIso ?? getGenuaryNow().toISOString(),
        removedReason: removedReason.trim() || "Unlinked",
    };
    await hsetField(GENUARY_STORE_KEYS.cupLinks, pairKey, updated);
    return updated;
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

export async function saveCupDisqualification(
    address: string,
    reason: string,
    addedAtIso?: string,
): Promise<StoredCupDisqualification> {
    const entry: StoredCupDisqualification = {
        address,
        reason: reason.trim(),
        addedAt: addedAtIso ?? getGenuaryNow().toISOString(),
    };
    await hsetField(GENUARY_STORE_KEYS.cupDisqualified, address, entry);
    return entry;
}

export async function markCupDisqualificationRemoved(
    address: string,
    removedReason: string,
    removedAtIso?: string,
): Promise<StoredCupDisqualification | null> {
    const existing = (await getCupDisqualifications())[address];
    if (!existing) return null;
    const updated: StoredCupDisqualification = {
        ...existing,
        removedAt: removedAtIso ?? getGenuaryNow().toISOString(),
        removedReason: removedReason.trim() || "Reinstated",
    };
    await hsetField(GENUARY_STORE_KEYS.cupDisqualified, address, updated);
    return updated;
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

export async function saveCupExclusion(
    opHash: string,
    contentIndex: number | null,
    reason: string,
    addedAtIso?: string,
): Promise<StoredCupExclusion> {
    const cleanOp = opHash.trim();
    const key = cupTransactionKey(cleanOp, contentIndex);
    const entry: StoredCupExclusion = {
        key,
        opHash: cleanOp,
        contentIndex,
        reason: reason.trim(),
        addedAt: addedAtIso ?? getGenuaryNow().toISOString(),
    };
    await hsetField(GENUARY_STORE_KEYS.cupExcluded, key, entry);
    return entry;
}

export async function markCupExclusionRemoved(
    key: string,
    removedReason: string,
    removedAtIso?: string,
): Promise<StoredCupExclusion | null> {
    const existing = (await getCupExclusions())[key];
    if (!existing) return null;
    const updated: StoredCupExclusion = {
        ...existing,
        removedAt: removedAtIso ?? getGenuaryNow().toISOString(),
        removedReason: removedReason.trim() || "Restored",
    };
    await hsetField(GENUARY_STORE_KEYS.cupExcluded, key, updated);
    return updated;
}

export async function getCupFinalResult(): Promise<StoredCupFinalResult | null> {
    const raw = await hgetFieldRaw(GENUARY_STORE_KEYS.cupResult, "final");
    if (!raw) return null;
    const parsed = parseJsonSafe(raw);
    if (!isRecord(parsed) || parsed.finalized !== true || !Array.isArray(parsed.standings)) {
        return null;
    }
    return parsed as unknown as StoredCupFinalResult;
}

export async function saveCupFinalResult(result: StoredCupFinalResult): Promise<void> {
    await hsetField(GENUARY_STORE_KEYS.cupResult, "final", result);
}

/** Atomic HSETNX freeze for the finalized Collector's Cup result. */
export async function saveCupFinalResultIfAbsent(result: StoredCupFinalResult): Promise<boolean> {
    return hsetFieldNx(GENUARY_STORE_KEYS.cupResult, "final", result);
}

/**
 * Atomic compare-and-set update for the finalized Collector's Cup result so
 * concurrent console actions (such as confirming eligibility and passing to
 * the next wallet) cannot silently overwrite each other.
 */
export async function mutateCupFinalResult<R>(
    mutator: (
        current: StoredCupFinalResult | null,
    ) =>
        | Promise<{ next: StoredCupFinalResult; result: R }>
        | { next: StoredCupFinalResult; result: R },
    maxRetries = 8,
): Promise<{
    readonly before: StoredCupFinalResult | null;
    readonly after: StoredCupFinalResult;
    readonly result: R;
}> {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        const expectedRaw = await hgetFieldRaw(GENUARY_STORE_KEYS.cupResult, "final");
        const parsed = expectedRaw ? parseJsonSafe(expectedRaw) : null;
        const current =
            isRecord(parsed) && parsed.finalized === true && Array.isArray(parsed.standings)
                ? (parsed as unknown as StoredCupFinalResult)
                : null;
        const { next, result } = await mutator(current);
        const ok = await hsetFieldCas(
            GENUARY_STORE_KEYS.cupResult,
            "final",
            expectedRaw,
            JSON.stringify(next),
        );
        if (ok) {
            return { before: current, after: next, result };
        }
    }
    throw new StoreUnavailableError(STORE_UNAVAILABLE_MESSAGE);
}

export async function deleteCupFinalResult(): Promise<void> {
    await hdelField(GENUARY_STORE_KEYS.cupResult, "final");
}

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
