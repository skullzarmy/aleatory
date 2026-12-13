/**
 * Server-only Genuary 2027 event store for the admin console.
 * Reads and writes the exact same `genuary27:` keys in Upstash Redis as the
 * public site (`src/lib/genuary-store.ts`), using Upstash's REST API directly
 * so the admin app stays lean with no extra dependency.
 */
import type { FrozenDrawResult, PayoutTransfer } from "@/lib/genuary-draw-core.mjs";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";

export type GenuaryAwardId = "week-1" | "week-2" | "week-3" | "week-4" | "grand";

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
    readonly ranking: string[];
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

const VALID_AWARDS = new Set<string>(["week-1", "week-2", "week-3", "week-4", "grand"]);
const KT1_RE = /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/;

// Process-local fallback for local dev/testing when Upstash Redis is unset.
const memoryStore = new Map<string, { value: unknown; exp?: number }>();

function redisConfig(): { url: string; token: string } | null {
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!url || !token) return null;
    return { url: url.replace(/\/+$/, ""), token };
}

export async function kvGet(key: string): Promise<unknown> {
    const cfg = redisConfig();
    if (cfg) {
        try {
            const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
                headers: { Authorization: `Bearer ${cfg.token}` },
                cache: "no-store",
                signal: AbortSignal.timeout(8_000),
            });
            if (!res.ok) return null;
            const body = (await res.json()) as { result?: unknown };
            if (body.result == null) return null;
            if (typeof body.result === "string") {
                try {
                    return JSON.parse(body.result);
                } catch {
                    return body.result;
                }
            }
            return body.result;
        } catch {
            return null;
        }
    }
    const item = memoryStore.get(key);
    if (!item) return null;
    if (item.exp && Date.now() > item.exp) {
        memoryStore.delete(key);
        return null;
    }
    return item.value;
}

export async function kvSet(key: string, value: unknown, ttlSec?: number): Promise<void> {
    const cfg = redisConfig();
    if (cfg) {
        const serialized = JSON.stringify(value);
        const cmd = ttlSec
            ? ["SET", key, serialized, "EX", String(ttlSec)]
            : ["SET", key, serialized];
        const res = await fetch(cfg.url, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${cfg.token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(cmd),
            signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) {
            throw new Error(`Redis write failed (${res.status}) for ${key}`);
        }
    }
    memoryStore.set(key, {
        value,
        exp: ttlSec ? Date.now() + ttlSec * 1000 : undefined,
    });
}

export async function kvDel(key: string): Promise<void> {
    const cfg = redisConfig();
    if (cfg) {
        await fetch(cfg.url, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${cfg.token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(["DEL", key]),
            signal: AbortSignal.timeout(8_000),
        }).catch(() => {});
    }
    memoryStore.delete(key);
}

export function resetAdminStoreForTesting() {
    memoryStore.clear();
}

export function getGenuaryNow(): Date {
    const raw = process.env.GENUARY_REHEARSAL_DATE?.trim();
    if (raw) {
        const ms = Date.parse(raw);
        if (Number.isFinite(ms)) return new Date(ms);
    }
    return new Date();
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

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseDayKey(raw: string): number | null {
    if (!/^\d{1,2}$/.test(raw)) return null;
    const n = Number.parseInt(raw, 10);
    return n >= 1 && n <= 31 ? n : null;
}

export async function getAllPrompts(): Promise<Record<number, StoredPrompt>> {
    const raw = await kvGet(GENUARY_STORE_KEYS.prompts);
    if (!isRecord(raw)) return {};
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

export async function savePrompt(
    day: number,
    prompt: StoredPrompt,
): Promise<Record<number, StoredPrompt>> {
    const all = await getAllPrompts();
    const title = prompt.title.trim();
    const credit = prompt.credit?.trim();
    if (!title) {
        delete all[day];
    } else {
        all[day] = credit ? { title, credit } : { title };
    }
    await kvSet(GENUARY_STORE_KEYS.prompts, all);
    return all;
}

export async function getAllFreeEntries(): Promise<Record<number, StoredDayFreeEntries>> {
    const raw = await kvGet(GENUARY_STORE_KEYS.freeEntries);
    if (!isRecord(raw)) return {};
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

export async function saveDayFreeEntries(
    day: number,
    data: StoredDayFreeEntries,
): Promise<Record<number, StoredDayFreeEntries>> {
    const all = await getAllFreeEntries();
    all[day] = data;
    await kvSet(GENUARY_STORE_KEYS.freeEntries, all);
    return all;
}

export async function getAllDrawResults(): Promise<Record<number, FrozenDrawResult>> {
    const raw = await kvGet(GENUARY_STORE_KEYS.results);
    if (!isRecord(raw)) return {};
    const out: Record<number, FrozenDrawResult> = {};
    for (const [k, v] of Object.entries(raw)) {
        const day = parseDayKey(k);
        if (!day || !isRecord(v) || typeof v.digest !== "string") continue;
        out[day] = v as unknown as FrozenDrawResult;
    }
    return out;
}

export async function saveDrawResult(day: number, result: FrozenDrawResult): Promise<void> {
    const all = await getAllDrawResults();
    all[day] = result;
    await kvSet(GENUARY_STORE_KEYS.results, all);
}

export async function getAllBallots(): Promise<
    Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>>
> {
    const raw = await kvGet(GENUARY_STORE_KEYS.ballots);
    if (!isRecord(raw)) return {};
    const out: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>> = {};
    for (const [award, byJuror] of Object.entries(raw)) {
        if (!VALID_AWARDS.has(award) || !isRecord(byJuror)) continue;
        const clean: Record<string, StoredBallot> = {};
        for (const [juror, b] of Object.entries(byJuror)) {
            if (!isTezosWalletAddress(juror) || !isRecord(b)) continue;
            clean[juror] = b as unknown as StoredBallot;
        }
        out[award as GenuaryAwardId] = clean;
    }
    return out;
}

export async function saveBallot(
    award: GenuaryAwardId,
    juror: string,
    ballot: StoredBallot,
): Promise<void> {
    const all = await getAllBallots();
    all[award] = { ...(all[award] ?? {}), [juror]: ballot };
    await kvSet(GENUARY_STORE_KEYS.ballots, all);
}

export async function getAllPicks(): Promise<Partial<Record<GenuaryAwardId, StoredPick>>> {
    const raw = await kvGet(GENUARY_STORE_KEYS.picks);
    if (!isRecord(raw)) return {};
    const out: Partial<Record<GenuaryAwardId, StoredPick>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (!VALID_AWARDS.has(award) || !isRecord(p)) continue;
        out[award as GenuaryAwardId] = p as unknown as StoredPick;
    }
    return out;
}

export async function savePick(award: GenuaryAwardId, pick: StoredPick): Promise<void> {
    const all = await getAllPicks();
    all[award] = pick;
    await kvSet(GENUARY_STORE_KEYS.picks, all);
}

export async function getAllPayouts(): Promise<Partial<Record<GenuaryAwardId, StoredPayout>>> {
    const raw = await kvGet(GENUARY_STORE_KEYS.payouts);
    if (!isRecord(raw)) return {};
    const out: Partial<Record<GenuaryAwardId, StoredPayout>> = {};
    for (const [award, p] of Object.entries(raw)) {
        if (!VALID_AWARDS.has(award) || !isRecord(p)) continue;
        out[award as GenuaryAwardId] = p as unknown as StoredPayout;
    }
    return out;
}

export async function savePayout(award: GenuaryAwardId, payout: StoredPayout): Promise<void> {
    const all = await getAllPayouts();
    all[award] = payout;
    await kvSet(GENUARY_STORE_KEYS.payouts, all);
}

export async function getBlocklistAdditions(): Promise<Record<string, StoredBlocklistEntry>> {
    const raw = await kvGet(GENUARY_STORE_KEYS.blocklist);
    if (!isRecord(raw)) return {};
    const out: Record<string, StoredBlocklistEntry> = {};
    for (const [addr, v] of Object.entries(raw)) {
        if (!KT1_RE.test(addr) || !isRecord(v) || typeof v.reason !== "string") continue;
        out[addr] = { reason: v.reason, addedAt: String(v.addedAt ?? "") };
    }
    return out;
}

export async function saveBlocklistAddition(address: string, reason: string): Promise<void> {
    const all = await getBlocklistAdditions();
    all[address] = { reason: reason.trim(), addedAt: new Date().toISOString() };
    await kvSet(GENUARY_STORE_KEYS.blocklist, all);
}

export async function deleteBlocklistAddition(address: string): Promise<void> {
    const all = await getBlocklistAdditions();
    delete all[address];
    await kvSet(GENUARY_STORE_KEYS.blocklist, all);
}

export async function getJurors(): Promise<string[]> {
    const raw = await kvGet(GENUARY_STORE_KEYS.jurors);
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.filter((a): a is string => isTezosWalletAddress(a)))];
}

export async function saveJurors(jurors: readonly string[]): Promise<string[]> {
    const clean = [...new Set(jurors.map((j) => j.trim()).filter(isTezosWalletAddress))];
    await kvSet(GENUARY_STORE_KEYS.jurors, clean);
    return clean;
}

export async function getAuditLog(): Promise<AuditLogEntry[]> {
    const raw = await kvGet(GENUARY_STORE_KEYS.audit);
    if (!Array.isArray(raw)) return [];
    return raw.filter(
        (e): e is AuditLogEntry =>
            isRecord(e) &&
            typeof e.at === "string" &&
            typeof e.actor === "string" &&
            typeof e.action === "string" &&
            typeof e.target === "string",
    );
}

export async function appendAuditLog(entry: Omit<AuditLogEntry, "at">): Promise<void> {
    const current = await getAuditLog();
    const next: AuditLogEntry = {
        at: new Date().toISOString(),
        actor: entry.actor,
        action: entry.action,
        target: entry.target,
        before: entry.before ?? null,
        after: entry.after ?? null,
    };
    await kvSet(GENUARY_STORE_KEYS.audit, [next, ...current]);
}
