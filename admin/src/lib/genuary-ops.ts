/**
 * Server-side atomic Genuary 2027 operational workflows shared by API routes
 * and unit tests:
 * - Payout preflight (`prepare`), recording (`confirming` -> `paid` | `needs-review`),
 *   and resolution (`Mark resolved`)
 * - Atomic Close day (lock free entries first via CAS, compute from locked list,
 *   save via HSETNX, unlock via CAS on any error)
 * - Free-entry timestamp validation
 */
import { NETWORK } from "./config";
import {
    checkCutoffFinality,
    findMatchingPayoutOperationOnChain,
    recomputeDayDrawAdmin,
    scanChainEntries,
    verifyPayoutOperationOnChain,
    type ChainScanSnapshot,
} from "./genuary-chain";
import {
    dayCutoffIso,
    eventWindowEndIso,
    type DrawSeedBlock,
    type ForfeitCategory,
    type FrozenDrawResult,
    type PayoutTransfer,
} from "./genuary-draw-core.mjs";
import {
    awardForDay,
    checkAwardPayoutReadiness,
    computeServerAwardTransfers,
    findAwardSchedule,
    getPendingGrandCarryoverTez,
} from "./genuary-rules";
import {
    appendAuditLog,
    deletePayout,
    getAllDrawResults,
    getAllForfeits,
    getAllPayouts,
    getAllPicks,
    getGenuaryNow,
    getGenuaryWindowStartIso,
    getPayoutWalletAddress,
    getPayoutWalletConfig,
    mutateDayFreeEntries,
    mutatePayout,
    revalidatePublicGenuary,
    saveDrawResult,
    saveDrawResultIfAbsent,
    saveForfeit,
    savePayout,
    type GenuaryAwardId,
    type StoredCancelledPayout,
    type StoredForfeit,
    type StoredPayout,
} from "./genuary-store";

export const PAYOUT_PREPARE_TTL_MS = 15 * 60 * 1000;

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

export function formatCutoffLabel(
    day: number,
    windowStartIso: string = getGenuaryWindowStartIso(),
): string {
    return dayCutoffIso(day, windowStartIso).slice(0, 16).replace("T", " ");
}

/**
 * Validates that a free entry's received timestamp is within
 * `[windowStart, dayCutoff(day, windowStart))`.
 */
export function validateFreeEntryReceivedAt(
    day: number,
    receivedAtRaw: string,
    windowStartIso: string = getGenuaryWindowStartIso(),
): { ok: true; iso: string } | { ok: false; error: string } {
    const ms = Date.parse(receivedAtRaw);
    if (!Number.isFinite(ms)) {
        return { ok: false, error: "Received (UTC) must be a valid timestamp." };
    }
    const startMs = Date.parse(windowStartIso);
    if (ms < startMs) {
        const startLabel = windowStartIso.slice(0, 16).replace("T", " ");
        return {
            ok: false,
            error: `Received time cannot be before ${startLabel} UTC.`,
        };
    }
    const cutoffMs = Date.parse(dayCutoffIso(day, windowStartIso));
    if (ms >= cutoffMs) {
        return {
            ok: false,
            error: `Received after Day ${day} closed for entries (${formatCutoffLabel(day, windowStartIso)} UTC)`,
        };
    }
    return { ok: true, iso: new Date(ms).toISOString() };
}

export interface AtomicCloseDeps {
    checkFinality?: typeof checkCutoffFinality;
    scanChain?: (force?: boolean) => Promise<ChainScanSnapshot>;
    recompute?: typeof recomputeDayDrawAdmin;
    revalidate?: () => Promise<void>;
    now?: () => Date;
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

    const now = (deps.now ?? getGenuaryNow)();
    const windowStartIso = getGenuaryWindowStartIso();
    const cutoff = dayCutoffIso(day, windowStartIso);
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
    findOnChain?: typeof findMatchingPayoutOperationOnChain;
    revalidate?: () => Promise<void>;
    nowMs?: () => number;
    replace?: boolean;
}

function toCancelledSnapshot(
    current: StoredPayout,
    cancelledAt: string,
    cancelledBy: string,
    cancelledReason: string,
): StoredCancelledPayout {
    return {
        transfers: current.transfers,
        ...(current.payoutWallet ? { payoutWallet: current.payoutWallet } : {}),
        ...(current.preparedBy ? { preparedBy: current.preparedBy } : {}),
        ...(current.preparedAt ? { preparedAt: current.preparedAt } : {}),
        cancelledAt,
        cancelledBy,
        cancelledReason,
    };
}

export interface PayoutExportBatch {
    readonly award: GenuaryAwardId;
    readonly network: string;
    readonly payoutWallet: string;
    readonly preparedAt: string;
    readonly expiresAt: string | null;
    readonly totalMutez: number;
    readonly totalTez: number;
    readonly transfers: PayoutTransfer[];
}

export function buildPayoutExportBatch(
    awardId: GenuaryAwardId,
    payout: StoredPayout,
): PayoutExportBatch {
    const totalMutez = payout.transfers.reduce((sum, t) => sum + t.amountMutez, 0);
    return {
        award: awardId,
        network: NETWORK,
        payoutWallet: payout.payoutWallet || payout.sender || payout.preparedBy || "",
        preparedAt: payout.preparedAt || new Date().toISOString(),
        expiresAt: payout.expiresAt ?? null,
        totalMutez,
        totalTez: totalMutez / 1_000_000,
        transfers: payout.transfers,
    };
}

/**
 * Preflight: locks a payout batch as `"awaiting-signature"` for the configured
 * payout wallet (`GENUARY_PAYOUT_WALLET`, falling back to
 * `ALEATORY_ADMIN_ADDRESS` only when unset). Same-wallet signing batches expire
 * after 15 minutes; external payout wallet batches stay open without expiry
 * until confirmed on chain, explicitly replaced, or cancelled by an admin.
 */
export async function prepareAwardPayout(
    awardId: GenuaryAwardId,
    actor: string,
    deps: PayoutOpDeps = {},
): Promise<StoredPayout> {
    const schedule = findAwardSchedule(awardId);
    if (!schedule) throw new OperationError("Invalid award.", 400);

    const walletConfig = getPayoutWalletConfig();
    if (walletConfig.error) {
        throw new OperationError(walletConfig.error, 400);
    }

    const [results, picks, payouts, forfeitsMap, chain] = await Promise.all([
        getAllDrawResults(),
        getAllPicks(),
        getAllPayouts(),
        getAllForfeits(),
        (deps.scanChain ?? scanChainEntries)(),
    ]);
    const forfeits = Object.values(forfeitsMap);

    const readiness = checkAwardPayoutReadiness(schedule, results, picks);
    if (!readiness.ready) {
        throw new OperationError(
            readiness.message ?? `${schedule.label} is not ready to pay.`,
            409,
        );
    }

    const carryoverInTez =
        schedule.id === "grand"
            ? 0
            : getPendingGrandCarryoverTez(results, picks, payouts, forfeits);

    const plannedTransfers = computeServerAwardTransfers(
        schedule,
        results,
        picks,
        chain.eligibleEntries,
        forfeits,
        carryoverInTez,
    );
    if (plannedTransfers.length === 0) {
        throw new OperationError(`No transfers computed for ${schedule.label}.`, 409);
    }

    const payoutWallet = walletConfig.address || actor;
    const externalSigning = payoutWallet !== actor;
    const nowMs = (deps.nowMs ?? (() => Date.now()))();
    const preparedAt = new Date(nowMs).toISOString();
    const expiresAt = externalSigning
        ? undefined
        : new Date(nowMs + PAYOUT_PREPARE_TTL_MS).toISOString();

    const {
        before,
        after,
        result: opResult,
    } = await mutatePayout<{ foundOnChain: boolean }>(schedule.id, async (current) => {
        let history = current?.history ? [...current.history] : [];
        const findOnChain = deps.findOnChain ?? findMatchingPayoutOperationOnChain;

        const checkHistoryOnChain = async (
            snapshots: readonly StoredCancelledPayout[],
        ): Promise<StoredPayout | null> => {
            for (const snap of snapshots) {
                const snapSender = snap.payoutWallet || payoutWallet;
                const matched = await findOnChain({
                    sender: snapSender,
                    sinceIso: snap.preparedAt || preparedAt,
                    expectedTransfers: snap.transfers,
                });
                if (matched) {
                    return {
                        status: "confirming",
                        transfers: snap.transfers,
                        payoutWallet: snapSender,
                        externalSigning: snapSender !== (snap.preparedBy || actor),
                        sender: snapSender,
                        preparedBy: snap.preparedBy || actor,
                        preparedAt: snap.preparedAt || preparedAt,
                        opHash: matched.opHash,
                        paidAt: matched.timestamp ?? preparedAt,
                        ...(history.length > 0 ? { history } : {}),
                    };
                }
            }
            return null;
        };

        if (current) {
            if (current.status === "cancelled") {
                const snapshotsToCheck: readonly StoredCancelledPayout[] =
                    history.length > 0
                        ? history
                        : [
                              toCancelledSnapshot(
                                  current,
                                  current.cancelledAt || preparedAt,
                                  current.cancelledBy || actor,
                                  current.cancelledReason || "Cancelled",
                              ),
                          ];
                const foundPrior = await checkHistoryOnChain(snapshotsToCheck);
                if (foundPrior) {
                    return { next: foundPrior, result: { foundOnChain: true } };
                }
            } else if (current.status === "awaiting-signature") {
                const isExternal = Boolean(current.externalSigning || !current.expiresAt);
                if (isExternal) {
                    if (!deps.replace) {
                        throw new OperationError(
                            `An exported payout batch is already open for ${schedule.label}. Confirm its operation hash, cancel it, or explicitly prepare a fresh batch.`,
                            409,
                        );
                    }
                    const senderToCheck = current.payoutWallet || current.sender || payoutWallet;
                    const found = await findOnChain({
                        sender: senderToCheck,
                        sinceIso: current.preparedAt || preparedAt,
                        expectedTransfers: current.transfers,
                    });
                    if (found) {
                        const confirming: StoredPayout = {
                            ...current,
                            status: "confirming",
                            opHash: found.opHash,
                            sender: senderToCheck,
                            paidAt: found.timestamp ?? preparedAt,
                        };
                        return {
                            next: confirming,
                            result: { foundOnChain: true },
                        };
                    }
                    const foundPrior = await checkHistoryOnChain(history);
                    if (foundPrior) {
                        const updatedHistory = [
                            ...history,
                            toCancelledSnapshot(
                                current,
                                preparedAt,
                                actor,
                                "Superseded by earlier exported batch confirmed on chain",
                            ),
                        ];
                        return {
                            next: { ...foundPrior, history: updatedHistory },
                            result: { foundOnChain: true },
                        };
                    }
                    history = [
                        ...history,
                        toCancelledSnapshot(
                            current,
                            preparedAt,
                            actor,
                            "Replaced with fresh batch",
                        ),
                    ];
                } else {
                    const expMs = current.expiresAt ? Date.parse(current.expiresAt) : 0;
                    if (Number.isFinite(expMs) && expMs > nowMs) {
                        throw new OperationError(
                            `A payout batch is already awaiting signature for ${schedule.label}.`,
                            409,
                        );
                    }
                    const foundPrior = await checkHistoryOnChain(history);
                    if (foundPrior) {
                        const updatedHistory = [
                            ...history,
                            toCancelledSnapshot(
                                current,
                                preparedAt,
                                actor,
                                "Superseded by earlier exported batch confirmed on chain",
                            ),
                        ];
                        return {
                            next: { ...foundPrior, history: updatedHistory },
                            result: { foundOnChain: true },
                        };
                    }
                }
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
            payoutWallet,
            ...(externalSigning ? { externalSigning: true } : {}),
            sender: payoutWallet,
            ...(carryoverInTez > 0 ? { includesGrandCarryoverTez: carryoverInTez } : {}),
            preparedBy: actor,
            preparedAt,
            ...(expiresAt ? { expiresAt } : {}),
            ...(history.length > 0 ? { history } : {}),
        };
        return { next, result: { foundOnChain: false } };
    });

    if (opResult.foundOnChain) {
        await appendAuditLog({
            actor,
            action: "payout.confirming",
            target: schedule.label,
            before,
            after,
        });
        return verifyAndTransitionConfirmingPayout(schedule.id, actor, deps);
    }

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
 * Cancels an open `"awaiting-signature"` payout batch inside one atomic CAS
 * update. For external payout wallet batches, checks TzKT since `preparedAt`
 * first: if a matching transfer batch is already on chain, records its
 * operation hash and moves the batch to `"confirming"` (and verifies it).
 * Otherwise keeps the record as `"cancelled"` with its history preserved.
 */
export async function cancelPreparedPayout(
    awardId: GenuaryAwardId,
    reason: string,
    actor: string,
    deps: PayoutOpDeps = {},
): Promise<{ readonly payout: StoredPayout; readonly foundOnChain: boolean }> {
    const schedule = findAwardSchedule(awardId);
    if (!schedule) throw new OperationError("Invalid award.", 400);

    const nowMs = (deps.nowMs ?? (() => Date.now()))();
    const nowIso = new Date(nowMs).toISOString();
    const cleanReason = reason.trim() || "Cancelled before broadcast";

    const {
        before,
        after,
        result: opResult,
    } = await mutatePayout<{ foundOnChain: boolean }>(schedule.id, async (current) => {
        if (!current || current.status !== "awaiting-signature") {
            throw new OperationError(
                `No open awaiting-signature payout batch to cancel for ${schedule.label}.`,
                409,
            );
        }
        const isExternal = Boolean(current.externalSigning || !current.expiresAt);
        if (isExternal) {
            const senderToCheck =
                current.payoutWallet || current.sender || getPayoutWalletAddress() || actor;
            const found = await (deps.findOnChain ?? findMatchingPayoutOperationOnChain)({
                sender: senderToCheck,
                sinceIso: current.preparedAt || nowIso,
                expectedTransfers: current.transfers,
            });
            if (found) {
                const confirming: StoredPayout = {
                    ...current,
                    status: "confirming",
                    opHash: found.opHash,
                    sender: senderToCheck,
                    paidAt: found.timestamp ?? nowIso,
                };
                return {
                    next: confirming,
                    result: { foundOnChain: true as const },
                };
            }
        }

        const history = [
            ...(current.history ?? []),
            toCancelledSnapshot(current, nowIso, actor, cleanReason),
        ];
        const cancelled: StoredPayout = {
            ...current,
            status: "cancelled",
            cancelledAt: nowIso,
            cancelledBy: actor,
            cancelledReason: cleanReason,
            history,
        };
        return { next: cancelled, result: { foundOnChain: false as const } };
    });

    if (opResult.foundOnChain) {
        await appendAuditLog({
            actor,
            action: "payout.confirming",
            target: schedule.label,
            before,
            after,
        });
        const verified = await verifyAndTransitionConfirmingPayout(schedule.id, actor, deps);
        return { payout: verified, foundOnChain: true };
    }

    await appendAuditLog({
        actor,
        action: "payout.cancel",
        target: schedule.label,
        before,
        after,
    });
    return { payout: after, foundOnChain: false };
}

/**
 * Records an operation hash against a valid `"awaiting-signature"` record,
 * transitions it to `"confirming"`, and verifies it on TzKT against the
 * configured payout wallet. External payout wallet batches do not expire.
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
        const isExternal = Boolean(current.externalSigning || !current.expiresAt);
        if (!isExternal) {
            const expMs = current.expiresAt ? Date.parse(current.expiresAt) : 0;
            if (!Number.isFinite(expMs) || expMs <= nowMs) {
                throw new OperationError(
                    `The prepared payout for ${schedule.label} has expired. Prepare a fresh batch before signing.`,
                    409,
                );
            }
        }
        const expectedSender =
            current.payoutWallet || current.sender || getPayoutWalletAddress() || actor;
        const next: StoredPayout = {
            ...current,
            status: "confirming",
            opHash: opHash.trim(),
            sender: expectedSender,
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
        expectedSender:
            existing.payoutWallet ||
            existing.sender ||
            getPayoutWalletAddress() ||
            existing.preparedBy ||
            actor,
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

/**
 * Marks a closed daily draw's prize forfeited (unclaimed after 14 days or
 * ineligible winner) with a required reason, moving the prize to the next
 * unclosed day's draw or to the grand prize after Day 31.
 */
export async function forfeitDayPrize(input: {
    day: number;
    category: ForfeitCategory;
    reason: string;
    actor: string;
    deps?: { revalidate?: () => Promise<void>; now?: () => Date };
}): Promise<{ forfeit: StoredForfeit; result: FrozenDrawResult }> {
    const { day, category, actor, deps = {} } = input;
    if (!Number.isInteger(day) || day < 1 || day > 31) {
        throw new OperationError("Day must be 1 to 31.", 400);
    }
    if (category !== "unclaimed" && category !== "ineligible") {
        throw new OperationError("Forfeit category must be unclaimed or ineligible.", 400);
    }
    const cleanReason = input.reason.trim();
    if (!cleanReason) {
        throw new OperationError("A reason is required to mark a prize forfeited.", 400);
    }

    const [results, forfeits, payouts] = await Promise.all([
        getAllDrawResults(),
        getAllForfeits(),
        getAllPayouts(),
    ]);

    const existing = results[day];
    if (!existing) {
        throw new OperationError(`Day ${day} is not closed yet.`, 409);
    }
    if (!existing.winner || !existing.prizeTez) {
        throw new OperationError(`Day ${day} has no winning prize to forfeit.`, 409);
    }
    if (existing.forfeit || forfeits[day]) {
        throw new OperationError(`Day ${day} prize is already marked forfeited.`, 409);
    }

    const awardId = awardForDay(day);
    const existingPayout = payouts[awardId];
    if (
        existingPayout &&
        (existingPayout.status === "paid" || existingPayout.status === "confirming")
    ) {
        throw new OperationError(
            `Cannot forfeit Day ${day}: ${awardId} payout is already ${existingPayout.status}.`,
            409,
        );
    }

    const now = (deps.now ?? getGenuaryNow)();
    const windowStartIso = getGenuaryWindowStartIso();
    const windowEndMs = Date.parse(eventWindowEndIso(windowStartIso));

    let destination: StoredForfeit["destination"] = { kind: "grand" };
    if (now.getTime() < windowEndMs) {
        for (let nextDay = day + 1; nextDay <= 31; nextDay++) {
            if (!results[nextDay]) {
                destination = { kind: "day", day: nextDay };
                break;
            }
        }
    }

    const forfeit: StoredForfeit = {
        day,
        originalWinner: existing.winner,
        amountTez: existing.prizeTez,
        category,
        reason: cleanReason,
        forfeitedAt: now.toISOString(),
        destination,
    };

    const updatedResult: FrozenDrawResult = {
        ...existing,
        forfeit: {
            originalWinner: forfeit.originalWinner,
            amountTez: forfeit.amountTez,
            category: forfeit.category,
            reason: forfeit.reason,
            forfeitedAt: forfeit.forfeitedAt,
            destination: forfeit.destination,
        },
    };

    await saveForfeit(forfeit);
    await saveDrawResult(day, updatedResult);
    await appendAuditLog({
        actor,
        action: "prize.forfeit",
        target: `Day ${day}`,
        before: existing,
        after: forfeit,
    });
    await (deps.revalidate ?? revalidatePublicGenuary)();

    return { forfeit, result: updatedResult };
}
