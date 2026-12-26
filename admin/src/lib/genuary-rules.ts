/**
 * Shared server-side eligibility, readiness, and payout batch helpers for the
 * Genuary 2027 admin API routes.
 */
import type { AdminGenuaryEntry } from "./genuary-chain";
import { CONSOLE_JUROR } from "./config";
import {
    activeCupWinner,
    CUP_PRIZE_MUTEZ,
    CUP_PRIZE_TEZ,
    type CupFinalResult,
} from "./genuary-cup-core.mjs";
import {
    computeAwardPayoutTransfers,
    computeGrandRolloverTez,
    type DrawForfeitRecord,
    type FrozenDrawResult,
    type PayoutTransfer,
} from "./genuary-draw-core.mjs";
import {
    getGenuaryAwardsForWindow,
    getGenuaryWindowStartIso,
    type GenuaryAwardId,
    type GenuaryAwardSchedule,
    type GenuaryPayoutKey,
    type AuditLogEntry,
    type StoredBallot,
    type StoredJurorEntry,
    type StoredPayout,
    type StoredPick,
} from "./genuary-store";

export function awardForDay(day: number): GenuaryAwardId {
    if (day <= 7) return "week-1";
    if (day <= 14) return "week-2";
    if (day <= 21) return "week-3";
    return "week-4";
}

/**
 * Whether a vote is still kept from the console. Whoever runs it is a juror too,
 * so how the others voted waits until their own vote is in or voting has closed.
 */
export function isAwardSealed(input: {
    readonly award: GenuaryAwardSchedule;
    readonly nowMs: number;
    readonly ballots: Readonly<Record<string, StoredBallot>>;
    readonly jurors: readonly string[];
    readonly jurorEntries: Readonly<Record<string, StoredJurorEntry>>;
    readonly consoleWallet: string;
}): boolean {
    const { award, nowMs, ballots, jurors, jurorEntries, consoleWallet } = input;
    if (nowMs >= Date.parse(award.votingEndIso)) return false;
    return !jurors.some(
        (juror) =>
            ballots[juror] &&
            (juror === consoleWallet || jurorEntries[juror]?.name === CONSOLE_JUROR),
    );
}

/** The audit log without what a sealed vote says, or what jurors saved before the grand vote opened. */
export function sealAudit(
    audit: readonly AuditLogEntry[],
    sealedLabels: ReadonlySet<string>,
    savesSealed: boolean,
): AuditLogEntry[] {
    return audit
        .filter((e) => !(savesSealed && (e.action === "grand.save" || e.action === "grand.unsave")))
        .map((e) =>
            e.action === "ballot.submit" && sealedLabels.has(e.target)
                ? { ...e, before: null, after: null }
                : e,
        );
}

/**
 * The ballots a tally counts: each one's signature checks out against what it
 * says, and its juror still sits on the jury. A removed juror's ballot, or one
 * that no longer verifies, is shown in the console but not counted.
 */
export function countableBallots(
    award: GenuaryAwardId,
    ballots: Readonly<Record<string, StoredBallot>>,
    seatedJurors: ReadonlySet<string>,
    verify: (award: GenuaryAwardId, juror: string, ballot: StoredBallot) => boolean,
): { juror: string; ranking: string[]; conflicts: string[] }[] {
    return Object.entries(ballots)
        .filter(([juror, b]) => seatedJurors.has(juror) && verify(award, juror, b))
        .map(([juror, b]) => ({ juror, ranking: [...b.ranking], conflicts: [...b.conflicts] }));
}

export interface AwardPayoutReadiness {
    readonly ready: boolean;
    readonly missingDays: number[];
    readonly missingPick: boolean;
    readonly message: string | null;
}

function formatDayList(days: readonly number[]): string {
    if (days.length === 0) return "";
    if (days.length === 1) return String(days[0]);
    if (days.length === 2) return `${days[0]} and ${days[1]}`;
    return `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}`;
}

/**
 * Returns Day 31 rollover + grand-destined forfeits waiting to be carried into
 * the next payout recorded by the console when the jury declined the grand prize.
 */
export function getPendingGrandCarryoverTez(
    results: Readonly<Record<number, FrozenDrawResult | undefined>>,
    picks: Readonly<Partial<Record<GenuaryAwardId, StoredPick>>>,
    payouts: Readonly<Partial<Record<GenuaryPayoutKey, StoredPayout>>>,
    forfeits: readonly DrawForfeitRecord[] = [],
): number {
    if (!picks.grand?.declined) return 0;
    const totalRollover = computeGrandRolloverTez(results, forfeits);
    if (totalRollover <= 0) return 0;
    // Never count the Collector's Cup payout toward the Art on Tezos prize pool.
    const alreadyCarried = Object.entries(payouts).some(
        ([key, p]) =>
            key !== "cup" &&
            p &&
            p.status !== "cancelled" &&
            (p.includesGrandCarryoverTez ?? 0) > 0,
    );
    return alreadyCarried ? 0 : totalRollover;
}

export function checkAwardPayoutReadiness(
    award: GenuaryAwardSchedule,
    results: Readonly<Record<number, FrozenDrawResult | undefined>>,
    picks: Readonly<Partial<Record<GenuaryAwardId, StoredPick>>>,
): AwardPayoutReadiness {
    if (award.id === "grand" && picks.grand?.declined) {
        return {
            ready: false,
            missingDays: [],
            missingPick: false,
            message:
                "Grand prize declined by the jury. Its prize, and any Day 31 rollover not carried into a later payout, stays in the payout wallet.",
        };
    }

    const missingDays: number[] = [];
    for (let d = award.startDay; d <= award.endDay; d++) {
        if (!results[d]) missingDays.push(d);
    }
    const missingPick = !picks[award.id];
    if (missingDays.length === 0 && !missingPick) {
        return { ready: true, missingDays: [], missingPick: false, message: null };
    }
    const dayStr = formatDayList(missingDays);
    if (missingDays.length > 0 && missingPick) {
        return {
            ready: false,
            missingDays,
            missingPick,
            message: `Add the draw results for Days ${dayStr} and publish the pick to build this payout.`,
        };
    }
    if (missingDays.length > 0) {
        return {
            ready: false,
            missingDays,
            missingPick,
            message: `Add the draw results for Days ${dayStr} to build this payout.`,
        };
    }
    return {
        ready: false,
        missingDays: [],
        missingPick: true,
        message: "Publish the pick to build this payout.",
    };
}

export function computeServerAwardTransfers(
    award: GenuaryAwardSchedule,
    results: Readonly<Record<number, FrozenDrawResult | undefined>>,
    picks: Readonly<Partial<Record<GenuaryAwardId, StoredPick>>>,
    entries: readonly AdminGenuaryEntry[],
    forfeits: readonly DrawForfeitRecord[] = [],
    carryoverInTez = 0,
): PayoutTransfer[] {
    const creatorsByGenerator: Record<string, string[]> = {};
    for (const e of entries) {
        creatorsByGenerator[e.address] = e.creators;
    }
    const pick = picks[award.id] ?? null;
    if (
        pick &&
        !pick.declined &&
        pick.creators &&
        pick.creators.length > 0 &&
        !creatorsByGenerator[pick.generator]
    ) {
        creatorsByGenerator[pick.generator] = pick.creators;
    }
    return computeAwardPayoutTransfers({
        award: award.id,
        startDay: award.startDay,
        endDay: award.endDay,
        prizeTez: award.prizeTez,
        resultsByDay: results,
        pick,
        creatorsByGenerator,
        forfeits,
        carryoverInTez,
    });
}

export function findAwardSchedule(
    awardId: string | null | undefined,
    windowStartIso: string = getGenuaryWindowStartIso(),
): GenuaryAwardSchedule | null {
    return getGenuaryAwardsForWindow(windowStartIso).find((a) => a.id === awardId) ?? null;
}

export interface CupPayoutReadiness {
    readonly ready: boolean;
    readonly winnerWallet: string | null;
    readonly message: string | null;
}

export function checkCupPayoutReadiness(
    finalResult: CupFinalResult | null | undefined,
): CupPayoutReadiness {
    if (!finalResult) {
        return {
            ready: false,
            winnerWallet: null,
            message: "Finalize the Collector's Cup count before preparing a payout.",
        };
    }
    const winner = activeCupWinner(finalResult);
    if (!winner) {
        return {
            ready: false,
            winnerWallet: null,
            message: "No eligible Collector's Cup winner in the finalized standings.",
        };
    }
    return {
        ready: true,
        winnerWallet: winner.wallet,
        message: null,
    };
}

export function computeCupPayoutTransfers(
    finalResult: CupFinalResult | null | undefined,
): PayoutTransfer[] {
    const readiness = checkCupPayoutReadiness(finalResult);
    if (!readiness.ready || !readiness.winnerWallet) return [];
    return [
        {
            recipient: readiness.winnerWallet,
            amountMutez: CUP_PRIZE_MUTEZ,
            amountTez: CUP_PRIZE_TEZ,
            reason: "Collector's Cup winner (FAFOlab)",
            kind: "cup",
        },
    ];
}
