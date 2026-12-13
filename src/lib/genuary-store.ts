/**
 * Server-only Genuary 2027 mutable event store backed by the site's Redis
 * store (`src/lib/cache.ts`) under keys namespaced `genuary27:`.
 *
 * Reads degrade cleanly to empty defaults on missing or malformed values,
 * logging each malformed key once so bad data never breaks a public page.
 */
import { BLOCKED_GENERATORS } from "./blocklist";
import { getRedis } from "./cache";
import { GENUARY_DAYS, getGenuaryClockState, type GenuaryAwardId } from "./genuary";
import {
    isTezosWalletAddress,
    type FrozenDrawResult,
    type PayoutTransfer,
} from "./genuary-draw-core.mjs";

export const GENUARY_STORE_KEYS = {
    prompts: "genuary27:prompts",
    freeEntries: "genuary27:free-entries",
    results: "genuary27:results",
    ballots: "genuary27:ballots",
    picks: "genuary27:picks",
    payouts: "genuary27:payouts",
    blocklist: "genuary27:blocklist",
    jurors: "genuary27:jurors",
    audit: "genuary27:audit",
} as const;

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
    readonly signedAt: string;
}

export interface StoredPick {
    readonly generator: string;
    readonly wallet: string;
    readonly announcement: string;
    readonly publishedAt: string;
    readonly splitWinners?: { readonly generator: string; readonly wallet: string }[];
}

export interface StoredPayout {
    readonly transfers: PayoutTransfer[];
    readonly opHash: string;
    readonly paidAt: string;
}

export interface StoredBlocklistEntry {
    readonly reason: string;
    readonly addedAt: string;
}

export interface AuditLogEntry {
    readonly at: string;
    readonly actor: string;
    readonly action: string;
    readonly target: string;
    readonly before: unknown;
    readonly after: unknown;
}

export interface PublicChangeEntry {
    readonly at: string;
    readonly action:
        | "blocklist.add"
        | "blocklist.remove"
        | "day.close"
        | "pick.publish"
        | "payout.record";
    readonly target: string;
    readonly summary: string;
    readonly detail?: string;
    readonly opHash?: string;
}

const VALID_AWARDS = new Set<string>(["week-1", "week-2", "week-3", "week-4", "grand"]);
const KT1_RE = /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/;

// Process-local fallback store for offline dev and unit tests when Redis is unset.
const memoryStore = new Map<string, unknown>();
const loggedMalformed = new Set<string>();

function warnMalformedOnce(key: string, detail: string) {
    if (loggedMalformed.has(key)) return;
    loggedMalformed.add(key);
    console.warn(`[genuary-store] ignoring malformed data for ${key}: ${detail}`);
}

export function resetGenuaryStoreForTesting() {
    memoryStore.clear();
    loggedMalformed.clear();
}

async function readRaw(key: string): Promise<unknown> {
    const redis = getRedis();
    if (redis) {
        try {
            return await redis.get<unknown>(key);
        } catch (err) {
            warnMalformedOnce(key, err instanceof Error ? err.message : "redis read failed");
            return null;
        }
    }
    return memoryStore.has(key) ? memoryStore.get(key) : null;
}

async function writeRaw(key: string, value: unknown): Promise<void> {
    const redis = getRedis();
    if (redis) {
        await redis.set(key, value);
    }
    memoryStore.set(key, value);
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
 * Current Genuary UTC clock. Respects server-only `GENUARY_REHEARSAL_DATE`
 * when set to a valid ISO timestamp; leave unset in production.
 */
export function getGenuaryNow(): Date {
    const raw = process.env.GENUARY_REHEARSAL_DATE?.trim();
    if (raw) {
        const ms = Date.parse(raw);
        if (Number.isFinite(ms)) return new Date(ms);
    }
    return new Date();
}

/** Number of days revealed (0 before Jan 1, 1..31 during Jan, 31 from Feb 1). */
export function revealedThroughDay(now: Date = getGenuaryNow()): number {
    const clock = getGenuaryClockState(now.getTime());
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

export async function getAllPrompts(): Promise<Record<number, StoredPrompt>> {
    const raw = await readRaw(GENUARY_STORE_KEYS.prompts);
    if (raw == null) return {};
    if (!isRecord(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.prompts, "expected object");
        return {};
    }
    const out: Record<number, StoredPrompt> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        if (!day || !isRecord(v) || typeof v.title !== "string" || !v.title.trim()) continue;
        const credit =
            typeof v.credit === "string" && v.credit.trim() ? v.credit.trim() : undefined;
        out[day] = credit ? { title: v.title.trim(), credit } : { title: v.title.trim() };
    }
    return out;
}

/** Returns only prompts for days up to the current UTC day. Never leaks future prompts. */
export async function getRevealedPrompts(
    now: Date = getGenuaryNow(),
): Promise<Record<number, StoredPrompt>> {
    const maxDay = revealedThroughDay(now);
    if (maxDay <= 0) return {};
    const all = await getAllPrompts();
    const out: Record<number, StoredPrompt> = {};
    for (let d = 1; d <= maxDay; d++) {
        if (all[d]) out[d] = all[d];
    }
    return out;
}

export async function setPrompt(day: number, prompt: StoredPrompt): Promise<void> {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError("Day must be 1..31");
    }
    const all = await getAllPrompts();
    const title = prompt.title.trim();
    const credit = prompt.credit?.trim();
    if (!title) {
        delete all[day];
    } else {
        all[day] = credit ? { title, credit } : { title };
    }
    await writeRaw(GENUARY_STORE_KEYS.prompts, all);
}

export async function getAllFreeEntries(): Promise<Record<number, StoredDayFreeEntries>> {
    const raw = await readRaw(GENUARY_STORE_KEYS.freeEntries);
    if (raw == null) return {};
    if (!isRecord(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.freeEntries, "expected object");
        return {};
    }
    const out: Record<number, StoredDayFreeEntries> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        if (!day || !isRecord(v)) continue;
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
        out[day] = closedAt ? { entries: list, closedAt } : { entries: list };
    }
    return out;
}

export async function getDayFreeEntries(day: number): Promise<StoredDayFreeEntries> {
    const all = await getAllFreeEntries();
    return all[day] ?? { entries: [] };
}

export async function setDayFreeEntries(day: number, data: StoredDayFreeEntries): Promise<void> {
    const all = await getAllFreeEntries();
    all[day] = data;
    await writeRaw(GENUARY_STORE_KEYS.freeEntries, all);
}

export async function getAllDrawResults(): Promise<Record<number, FrozenDrawResult>> {
    const raw = await readRaw(GENUARY_STORE_KEYS.results);
    if (raw == null) return {};
    if (!isRecord(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.results, "expected object");
        return {};
    }
    const out: Record<number, FrozenDrawResult> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        if (
            !day ||
            !isRecord(v) ||
            typeof v.digest !== "string" ||
            !isRecord(v.seedBlock) ||
            typeof v.seedBlock.hash !== "string"
        ) {
            continue;
        }
        out[day] = v as unknown as FrozenDrawResult;
    }
    return out;
}

export async function getDrawResult(day: number): Promise<FrozenDrawResult | null> {
    const all = await getAllDrawResults();
    return all[day] ?? null;
}

export async function setDrawResult(day: number, result: FrozenDrawResult): Promise<void> {
    const all = await getAllDrawResults();
    all[day] = result;
    await writeRaw(GENUARY_STORE_KEYS.results, all);
}

export async function getAllBallots(): Promise<
    Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>>
> {
    const raw = await readRaw(GENUARY_STORE_KEYS.ballots);
    if (raw == null) return {};
    if (!isRecord(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.ballots, "expected object");
        return {};
    }
    const out: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>> = {};
    for (const [award, byJuror] of Object.entries(raw)) {
        if (!VALID_AWARDS.has(award) || !isRecord(byJuror)) continue;
        const clean: Record<string, StoredBallot> = {};
        for (const [juror, b] of Object.entries(byJuror)) {
            if (
                !isTezosWalletAddress(juror) ||
                !isRecord(b) ||
                !Array.isArray(b.ranking) ||
                !Array.isArray(b.conflicts) ||
                typeof b.signature !== "string" ||
                typeof b.signedAt !== "string"
            ) {
                continue;
            }
            clean[juror] = {
                ranking: b.ranking.filter((x): x is string => typeof x === "string").slice(0, 3),
                conflicts: b.conflicts.filter((x): x is string => typeof x === "string"),
                signature: b.signature,
                signedAt: b.signedAt,
            };
        }
        out[award as GenuaryAwardId] = clean;
    }
    return out;
}

export async function setBallot(
    award: GenuaryAwardId,
    juror: string,
    ballot: StoredBallot,
): Promise<void> {
    const all = await getAllBallots();
    const existing = all[award] ?? {};
    all[award] = { ...existing, [juror]: ballot };
    await writeRaw(GENUARY_STORE_KEYS.ballots, all);
}

export async function getAllPicks(): Promise<Partial<Record<GenuaryAwardId, StoredPick>>> {
    const raw = await readRaw(GENUARY_STORE_KEYS.picks);
    if (raw == null) return {};
    if (!isRecord(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.picks, "expected object");
        return {};
    }
    const out: Partial<Record<GenuaryAwardId, StoredPick>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (
            !VALID_AWARDS.has(award) ||
            !isRecord(p) ||
            typeof p.generator !== "string" ||
            typeof p.wallet !== "string" ||
            typeof p.announcement !== "string" ||
            typeof p.publishedAt !== "string"
        ) {
            continue;
        }
        out[award as GenuaryAwardId] = {
            generator: p.generator,
            wallet: p.wallet,
            announcement: p.announcement,
            publishedAt: p.publishedAt,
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
    const all = await getAllPicks();
    all[award] = pick;
    await writeRaw(GENUARY_STORE_KEYS.picks, all);
}

export async function getAllPayouts(): Promise<Partial<Record<GenuaryAwardId, StoredPayout>>> {
    const raw = await readRaw(GENUARY_STORE_KEYS.payouts);
    if (raw == null) return {};
    if (!isRecord(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.payouts, "expected object");
        return {};
    }
    const out: Partial<Record<GenuaryAwardId, StoredPayout>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (
            !VALID_AWARDS.has(award) ||
            !isRecord(p) ||
            !Array.isArray(p.transfers) ||
            typeof p.opHash !== "string" ||
            typeof p.paidAt !== "string"
        ) {
            continue;
        }
        out[award as GenuaryAwardId] = p as unknown as StoredPayout;
    }
    return out;
}

export async function setPayout(award: GenuaryAwardId, payout: StoredPayout): Promise<void> {
    const all = await getAllPayouts();
    all[award] = payout;
    await writeRaw(GENUARY_STORE_KEYS.payouts, all);
}

export async function getBlocklistAdditions(): Promise<Record<string, StoredBlocklistEntry>> {
    const raw = await readRaw(GENUARY_STORE_KEYS.blocklist);
    if (raw == null) return {};
    if (!isRecord(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.blocklist, "expected object");
        return {};
    }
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
        out[addr] = { reason: v.reason, addedAt: v.addedAt };
    }
    return out;
}

export async function addBlockedGenerator(address: string, reason: string): Promise<void> {
    if (!KT1_RE.test(address)) throw new Error("Invalid generator KT1 address");
    const all = await getBlocklistAdditions();
    all[address] = { reason: reason.trim(), addedAt: new Date().toISOString() };
    await writeRaw(GENUARY_STORE_KEYS.blocklist, all);
}

export async function removeBlockedGenerator(address: string): Promise<void> {
    const all = await getBlocklistAdditions();
    delete all[address];
    await writeRaw(GENUARY_STORE_KEYS.blocklist, all);
}

/** Effective blocklist = static `BLOCKED_GENERATORS` union dynamic store additions. */
export async function getEffectiveBlocklist(): Promise<ReadonlySet<string>> {
    const additions = await getBlocklistAdditions();
    const out = new Set<string>(BLOCKED_GENERATORS);
    for (const addr of Object.keys(additions)) {
        out.add(addr);
    }
    return out;
}

export async function getJurors(): Promise<string[]> {
    const raw = await readRaw(GENUARY_STORE_KEYS.jurors);
    if (raw == null) return [];
    if (!Array.isArray(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.jurors, "expected array");
        return [];
    }
    return [...new Set(raw.filter((a): a is string => isTezosWalletAddress(a)))];
}

export async function setJurors(jurors: readonly string[]): Promise<string[]> {
    const clean = [...new Set(jurors.map((j) => j.trim()).filter(isTezosWalletAddress))];
    await writeRaw(GENUARY_STORE_KEYS.jurors, clean);
    return clean;
}

export async function getAuditLog(): Promise<AuditLogEntry[]> {
    const raw = await readRaw(GENUARY_STORE_KEYS.audit);
    if (raw == null) return [];
    if (!Array.isArray(raw)) {
        warnMalformedOnce(GENUARY_STORE_KEYS.audit, "expected array");
        return [];
    }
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
    const current = await getAuditLog();
    const next: AuditLogEntry = {
        at: entry.at ?? new Date().toISOString(),
        actor: entry.actor,
        action: entry.action,
        target: entry.target,
        before: entry.before ?? null,
        after: entry.after ?? null,
    };
    await writeRaw(GENUARY_STORE_KEYS.audit, [next, ...current]);
}

const PUBLIC_ACTIONS = new Set([
    "blocklist.add",
    "blocklist.remove",
    "day.close",
    "pick.publish",
    "payout.record",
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
            out.push({
                at: item.at,
                action: "blocklist.remove",
                target: item.target,
                summary: `Unblocked generator ${item.target}`,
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
        } else if (item.action === "pick.publish") {
            const generator = typeof after?.generator === "string" ? after.generator : "";
            out.push({
                at: item.at,
                action: "pick.publish",
                target: item.target,
                summary: `Published ${item.target} pick`,
                detail: generator ? `Generator: ${generator}` : undefined,
            });
        } else if (item.action === "payout.record") {
            const opHash = typeof after?.opHash === "string" ? after.opHash : undefined;
            const count = Array.isArray(after?.transfers) ? after.transfers.length : 0;
            out.push({
                at: item.at,
                action: "payout.record",
                target: item.target,
                summary: `Recorded ${item.target} payout (${count} ${count === 1 ? "transfer" : "transfers"})`,
                opHash,
            });
        }
    }
    return out;
}
