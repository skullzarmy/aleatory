/**
 * Server-side atomic Genuary 2027 operational workflows shared by API routes
 * and unit tests:
 * - Payout preflight (`prepare`), recording (`confirming` -> `paid` | `needs-review`),
 *   and resolution (`Mark resolved`)
 * - Atomic Close day (lock free entries first via CAS, compute from locked list,
 *   save via HSETNX, unlock via CAS on any error)
 * - Free-entry timestamp validation
 */
import {
    checkCutoffFinality,
    recomputeDayDrawAdmin,
    scanChainEntries,
    verifyPayoutOperationOnChain,
    type ChainScanSnapshot,
} from "./genuary-chain";
import { dayCutoffIso, type DrawSeedBlock, type FrozenDrawResult } from "./genuary-draw-core.mjs";
import {
    checkAwardPayoutReadiness,
    computeServerAwardTransfers,
    findAwardSchedule,
} from "./genuary-rules";
import {
    appendAuditLog,
    deletePayout,
    getAllDrawResults,
    getAllPayouts,
    getAllPicks,
    getGenuaryNow,
    mutateDayFreeEntries,
    mutatePayout,
    revalidatePublicGenuary,
    saveDrawResultIfAbsent,
    savePayout,
    type GenuaryAwardId,
    type StoredPayout,
} from "./genuary-store";

export const PAYOUT_PREPARE_TTL_MS = 15 * 60 * 1000;
const GENUARY_START_MS = Date.parse("2027-01-01T00:00:00Z");

export class OperationError extends Error {
    readonly status: number;
    readonly details?: string[];
    readonly payout?: StoredPayout;
    constructor(
        message: string,
        status = 409,
        extra?: { details?: string[]; payout?: StoredPayout },
    ) {
        super(message);
        this.name = "OperationError";
        this.status = status;
        this.details = extra?.details;
        this.payout = extra?.payout;
    }
}

export function formatCutoffLabel(day: number): string {
    // "2027-01-02T00:00:00.000Z" -> "2027-01-02 00:00"
    return dayCutoffIso(day).slice(0, 16).replace("T", " ");
}

/**
 * Validates that a free entry's received timestamp is within
 * [2027-01-01 00:00 UTC, dayCutoff(day)).
 */
export function validateFreeEntryReceivedAt(
    day: number,
    receivedAtRaw: string,
): { ok: true; iso: string } | { ok: false; error: string } {
    const ms = Date.parse(receivedAtRaw);
    if (!Number.isFinite(ms)) {
        return { ok: false, error: "Received (UTC) must be a valid timestamp." };
    }
    if (ms < GENUARY_START_MS) {
        return {
            ok: false,
            error: "Received time cannot be before Jan 1 00:00 UTC.",
        };
    }
    const cutoffMs = Date.parse(dayCutoffIso(day));
    if (ms >= cutoffMs) {
        return {
            ok: false,
            error: `Received after Day ${day} closed for entries (${formatCutoffLabel(day)} UTC)`,
        };
    }
    return { ok: true, iso: new Date(ms).toISOString() };
}

export interface AtomicCloseDeps {
    checkFinality?: typeof checkCutoffFinality;
    scanChain?: (force?: boolean) => Promise<ChainScanSnapshot>;
    recompute?: typeof recomputeDayDrawAdmin;
    revalidate?: () => Promise<void>;
}

/**
 * Atomically closes Day N:
 * 1. Validates ordering (`Close Day N-1 first.`) and cutoff time.
 * 2. Locks `free-entries[day].closedAt` first via CAS. If already set, refuses
 *    with `"Day N is already closing or closed."`.
 * 3. Checks finality, runs fresh chain scan, computes draw from the exact locked
 *    free entries list, and stores the result via `HSETNX`.
 * 4. If any step after locking fails, removes `closedAt` via CAS so the day can
 *    be closed again.
 */
export async function executeAtomicCloseDay(
    day: number,
    actor: string,
    deps: AtomicCloseDeps = {},
): Promise<FrozenDrawResult> {
    if (!Number.isInteger(day) || day < 1 || day > 31) {
        throw new OperationError("Day must be 1 to 31.", 400);
    }

    const existingResults = await getAllDrawResults();
    if (existingResults[day]) {
        throw new OperationError(`Day ${day} is already closing or closed.`, 409);
    }
    if (day > 1 && !existingResults[day - 1]) {
        throw new OperationError(`Close Day ${day - 1} first.`, 409);
    }

    const now = getGenuaryNow();
    const cutoff = dayCutoffIso(day);
    if (now.getTime() < Date.parse(cutoff)) {
        throw new OperationError(
            `Day ${day} cannot be closed before its UTC cutoff (${cutoff}).`,
            409,
        );
    }

    const closedAt = now.toISOString();

    // Step 1: Lock the day's free entries first via atomic CAS.
    const { after: lockedFree } = await mutateDayFreeEntries(day, (current) => {
        if (current.closedAt) {
            throw new OperationError(`Day ${day} is already closing or closed.`, 409);
        }
        return {
            next: { ...current, closedAt },
            result: true,
        };
    });

    const unlockIfOurs = async () => {
        try {
            await mutateDayFreeEntries(day, (current) => {
                if (current.closedAt !== closedAt) {
                    return { next: current, result: false };
                }
                return { next: { entries: current.entries }, result: true };
            });
        } catch {
            // Preserve the original failure if unlock fails.
        }
    };

    try {
        const finality = await (deps.checkFinality ?? checkCutoffFinality)(day);
        if (!finality.settled) {
            throw new OperationError(finality.reason, 409);
        }

        const freshChain = await (deps.scanChain ?? scanChainEntries)(true);
        const { result, error } = await (deps.recompute ?? recomputeDayDrawAdmin)(
            day,
            closedAt,
            freshChain,
            finality.seedBlock as DrawSeedBlock,
            lockedFree.entries,
        );
        if (!result) {
            throw new OperationError(error || `Could not compute draw for Day ${day}.`, 409);
        }

        // Save result only if no result exists for that day (HSETNX).
        const saved = await saveDrawResultIfAbsent(day, result);
        if (!saved) {
            throw new OperationError(`Day ${day} is already closing or closed.`, 409);
        }

        await appendAuditLog({
            actor,
            action: "day.close",
            target: `Day ${day}`,
            before: null,
            after: {
                closedAt,
                freeEntryCount: lockedFree.entries.length,
                freeEntriesHash: result.freeEntriesHash,
                winner: result.winner,
                digest: result.digest,
                seedBlock: result.seedBlock,
            },
        });
        await (deps.revalidate ?? revalidatePublicGenuary)();

        return result;
    } catch (err) {
        await unlockIfOurs();
        throw err;
    }
}

export interface PayoutOpDeps {
    scanChain?: (force?: boolean) => Promise<ChainScanSnapshot>;
    verifyOnChain?: typeof verifyPayoutOperationOnChain;
    revalidate?: () => Promise<void>;
    nowMs?: () => number;
}

/**
 * Preflight: locks a payout batch as `"awaiting-signature"` with a 15-minute
 * expiry, returning the exact server-computed transfers to sign.
 */
export async function prepareAwardPayout(
    awardId: GenuaryAwardId,
    actor: string,
    deps: PayoutOpDeps = {},
): Promise<StoredPayout> {
    const schedule = findAwardSchedule(awardId);
    if (!schedule) throw new OperationError("Invalid award.", 400);

    const [results, picks, chain] = await Promise.all([
        getAllDrawResults(),
        getAllPicks(),
        (deps.scanChain ?? scanChainEntries)(),
    ]);

    const readiness = checkAwardPayoutReadiness(schedule, results, picks);
    if (!readiness.ready) {
        throw new OperationError(
            readiness.message ?? `${schedule.label} is not ready to pay.`,
            409,
        );
    }

    const plannedTransfers = computeServerAwardTransfers(
        schedule,
        results,
        picks,
        chain.eligibleEntries,
    );
    if (plannedTransfers.length === 0) {
        throw new OperationError(`No transfers computed for ${schedule.label}.`, 409);
    }

    const nowMs = (deps.nowMs ?? (() => Date.now()))();
    const preparedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + PAYOUT_PREPARE_TTL_MS).toISOString();

    const { before, after } = await mutatePayout(schedule.id, (current) => {
        if (current) {
            if (current.status === "awaiting-signature") {
                const expMs = current.expiresAt ? Date.parse(current.expiresAt) : 0;
                if (Number.isFinite(expMs) && expMs > nowMs) {
                    throw new OperationError(
                        `A payout batch is already awaiting signature for ${schedule.label}.`,
                        409,
                    );
                }
                // Expired awaiting-signature record can be replaced.
            } else if (current.status === "needs-review") {
                throw new OperationError(
                    `${schedule.label} payout needs review before any further payout.`,
                    409,
                );
            } else {
                throw new OperationError(
                    `A payout record already exists for ${schedule.label} (${current.status}).`,
                    409,
                );
            }
        }
        const next: StoredPayout = {
            status: "awaiting-signature",
            transfers: plannedTransfers,
            preparedBy: actor,
            preparedAt,
            expiresAt,
        };
        return { next, result: next };
    });

    await appendAuditLog({
        actor,
        action: "payout.prepare",
        target: schedule.label,
        before,
        after,
    });

    return after;
}

/**
 * Records an operation hash against a valid, non-expired `"awaiting-signature"`
 * record, transitions it to `"confirming"`, and verifies it on TzKT.
 */
export async function recordPreparedPayout(
    awardId: GenuaryAwardId,
    opHash: string,
    actor: string,
    deps: PayoutOpDeps = {},
): Promise<StoredPayout> {
    const schedule = findAwardSchedule(awardId);
    if (!schedule) throw new OperationError("Invalid award.", 400);
    if (!opHash.trim()) throw new OperationError("Operation hash is required.", 400);

    const nowMs = (deps.nowMs ?? (() => Date.now()))();
    const nowIso = new Date(nowMs).toISOString();

    const { before, after: confirming } = await mutatePayout(schedule.id, (current) => {
        if (!current || current.status !== "awaiting-signature") {
            throw new OperationError(
                `No prepared payout awaiting signature for ${schedule.label}. Prepare the batch first.`,
                409,
            );
        }
        const expMs = current.expiresAt ? Date.parse(current.expiresAt) : 0;
        if (!Number.isFinite(expMs) || expMs <= nowMs) {
            throw new OperationError(
                `The prepared payout for ${schedule.label} has expired. Prepare a fresh batch before signing.`,
                409,
            );
        }
        const next: StoredPayout = {
            ...current,
            status: "confirming",
            opHash: opHash.trim(),
            sender: actor,
            paidAt: nowIso,
        };
        return { next, result: next };
    });

    await appendAuditLog({
        actor,
        action: "payout.confirming",
        target: schedule.label,
        before,
        after: confirming,
    });

    return verifyAndTransitionConfirmingPayout(schedule.id, actor, deps);
}

/**
 * Verifies a `"confirming"` payout on TzKT, transitioning it to `"paid"` on
 * confirmation or `"needs-review"` on mismatch (keeping the record to block
 * further payouts until resolved).
 */
export async function verifyAndTransitionConfirmingPayout(
    awardId: GenuaryAwardId,
    actor: string,
    deps: PayoutOpDeps = {},
): Promise<StoredPayout> {
    const schedule = findAwardSchedule(awardId);
    if (!schedule) throw new OperationError("Invalid award.", 400);

    const payouts = await getAllPayouts();
    const existing = payouts[schedule.id];
    if (!existing) throw new OperationError("No payout record found.", 404);
    if (existing.status === "paid") return existing;
    if (existing.status !== "confirming" || !existing.opHash) {
        throw new OperationError(`Payout for ${schedule.label} is not confirming.`, 409);
    }

    const check = await (deps.verifyOnChain ?? verifyPayoutOperationOnChain)({
        opHash: existing.opHash,
        expectedSender: existing.sender || existing.preparedBy || actor,
        expectedTransfers: existing.transfers,
    });

    if (check.status === "mismatch") {
        const needsReview: StoredPayout = {
            ...existing,
            status: "needs-review",
            mismatchDetails: check.details,
        };
        await savePayout(schedule.id, needsReview);
        await appendAuditLog({
            actor,
            action: "payout.mismatch",
            target: schedule.label,
            before: existing,
            after: needsReview,
        });
        throw new OperationError("Operation doesn't match the planned payout", 409, {
            details: check.details,
            payout: needsReview,
        });
    }

    if (check.status === "confirmed") {
        const paidRecord: StoredPayout = {
            ...existing,
            status: "paid",
            confirmedAt: new Date((deps.nowMs ?? (() => Date.now()))()).toISOString(),
        };
        await savePayout(schedule.id, paidRecord);
        await appendAuditLog({
            actor,
            action: "payout.record",
            target: schedule.label,
            before: existing,
            after: paidRecord,
        });
        await (deps.revalidate ?? revalidatePublicGenuary)();
        return paidRecord;
    }

    return existing;
}

/**
 * Resolves a `"needs-review"` payout record with a required audited reason:
 * - `"paid"`: marks the payout as paid (sent correctly or fixed by hand).
 * - `"clear"`: removes the record (nothing was sent), unblocking preparation.
 */
export async function resolveNeedsReviewPayout(
    awardId: GenuaryAwardId,
    outcome: "paid" | "clear",
    reason: string,
    actor: string,
    deps: PayoutOpDeps = {},
): Promise<StoredPayout | null> {
    const schedule = findAwardSchedule(awardId);
    if (!schedule) throw new OperationError("Invalid award.", 400);
    const cleanReason = reason.trim();
    if (!cleanReason) {
        throw new OperationError("A reason is required to resolve a payout.", 400);
    }

    const payouts = await getAllPayouts();
    const existing = payouts[schedule.id];
    if (!existing || existing.status !== "needs-review") {
        throw new OperationError(`No payout needing review for ${schedule.label}.`, 409);
    }

    const nowIso = new Date((deps.nowMs ?? (() => Date.now()))()).toISOString();

    if (outcome === "paid") {
        const resolved: StoredPayout = {
            ...existing,
            status: "paid",
            confirmedAt: nowIso,
            resolvedReason: cleanReason,
            resolvedAt: nowIso,
        };
        await savePayout(schedule.id, resolved);
        await appendAuditLog({
            actor,
            action: "payout.resolve",
            target: schedule.label,
            before: existing,
            after: { outcome: "paid", reason: cleanReason, payout: resolved },
        });
        await (deps.revalidate ?? revalidatePublicGenuary)();
        return resolved;
    }

    await deletePayout(schedule.id);
    await appendAuditLog({
        actor,
        action: "payout.resolve",
        target: schedule.label,
        before: existing,
        after: { outcome: "clear", reason: cleanReason },
    });
    await (deps.revalidate ?? revalidatePublicGenuary)();
    return null;
}
