import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies, verifyStoredBallotSignature } from "@/lib/auth";
import { checkCutoffFinality, recomputeDayDrawAdmin, scanChainEntries } from "@/lib/genuary-chain";
import { computeAdminCollectorsCup } from "@/lib/genuary-cup-chain";
import {
    checkAwardPayoutReadiness,
    checkCupPayoutReadiness,
    computeCupPayoutTransfers,
    computeServerAwardTransfers,
    countableBallots,
    getPendingGrandCarryoverTez,
    isAwardSealed,
    sealAudit,
    type AwardPayoutReadiness,
} from "@/lib/genuary-rules";
import { filterEligibleAwardEntries, grandShortlist } from "@/lib/genuary-jury-core";
import {
    getAllBallots,
    getAllDrawResults,
    getAllForfeits,
    getAllFreeEntries,
    getAllPayouts,
    getAllPicks,
    getAllPrompts,
    getAllSaves,
    getAuditLog,
    getBlocklistAdditions,
    getCupDisqualifications,
    getCupExclusions,
    getCupFinalResult,
    getCupIneligibleAdditions,
    getCupLinks,
    getCupPayoutWalletConfig,
    getEffectiveBlocklistEntries,
    getEffectiveBlocklistSet,
    getEffectiveIneligibleEntries,
    getEffectiveIneligibleSet,
    getGenuaryAwardsForWindow,
    getGenuaryNow,
    getGenuaryRehearsalInfo,
    getGenuaryWindowStartIso,
    getIneligibleAdditions,
    getJurorEntries,
    getJurors,
    getPayoutWalletConfig,
    getThemesPublished,
    syncPublishedCupPayoutWallet,
    type GenuaryAwardId,
    type GenuaryAwardSchedule,
    type GenuaryPayoutKey,
    type StoredBallot,
} from "@/lib/genuary-store";
import {
    compareDrawResults,
    computeJuryTally,
    dayCutoffIso,
    eventWindowEndIso,
    type FrozenDrawResult,
    type JuryTallyResult,
    type PayoutTransfer,
} from "@/lib/genuary-draw-core.mjs";

export const dynamic = "force-dynamic";

function currentUtcDay(now: Date, windowStartIso: string): number | null {
    const startMs = Date.parse(windowStartIso);
    const endMs = Date.parse(eventWindowEndIso(windowStartIso));
    const ms = now.getTime();
    if (ms < startMs || ms >= endMs) return null;
    return Math.min(31, Math.floor((ms - startMs) / 86_400_000) + 1);
}

function awardVotingOpen(award: GenuaryAwardSchedule, nowMs: number): boolean {
    return nowMs >= Date.parse(award.votingStartIso) && nowMs < Date.parse(award.votingEndIso);
}

function awardVotingClosed(award: GenuaryAwardSchedule, nowMs: number): boolean {
    return nowMs >= Date.parse(award.votingEndIso);
}

export async function GET() {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session) {
            return NextResponse.json({ error: "Sign in required." }, { status: 401 });
        }

        const now = getGenuaryNow();
        const nowMs = now.getTime();
        const windowStartIso = getGenuaryWindowStartIso();
        const rehearsal = getGenuaryRehearsalInfo();
        const awards = getGenuaryAwardsForWindow(windowStartIso);
        const todayDay = currentUtcDay(now, windowStartIso);

        const [
            chain,
            ballotsAll,
            effectiveBlocklist,
            effectiveIneligible,
            blockedSet,
            ineligibleSet,
        ] = await Promise.all([
            scanChainEntries().catch(() => ({
                factories: [] as string[],
                publishedEntries: [],
                eligibleEntries: [],
            })),
            getAllBallots(),
            getEffectiveBlocklistEntries(),
            getEffectiveIneligibleEntries(),
            getEffectiveBlocklistSet(),
            getEffectiveIneligibleSet(),
        ]);

        // Entries that can win: blocklisted and ineligible-creator entries are left out.
        const eligibleEntries = chain.eligibleEntries.filter(
            (e) => !blockedSet.has(e.address) && !e.creators.some((c) => ineligibleSet.has(c)),
        );

        const awardsWithStatus = awards.map((a) => ({
            ...a,
            votingOpen: awardVotingOpen(a, nowMs),
            votingClosed: awardVotingClosed(a, nowMs),
        }));

        const themesPublished = getThemesPublished();
        const [
            prompts,
            freeEntries,
            results,
            forfeits,
            picks,
            payouts,
            blocklist,
            ineligible,
            jurors,
            jurorEntries,
            audit,
            cupIneligible,
            cupLinks,
            cupDisqualified,
            cupExcluded,
            cupFinal,
            saves,
        ] = await Promise.all([
            getAllPrompts(),
            getAllFreeEntries(),
            getAllDrawResults(),
            getAllForfeits(),
            getAllPicks(),
            getAllPayouts(),
            getBlocklistAdditions(),
            getIneligibleAdditions(),
            getJurors(),
            getJurorEntries(),
            getAuditLog(),
            getCupIneligibleAdditions(),
            getCupLinks(),
            getCupDisqualifications(),
            getCupExclusions(),
            getCupFinalResult(),
            getAllSaves(),
        ]);

        // Keep published Cup payout wallet synced in Redis for the public site.
        await syncPublishedCupPayoutWallet().catch(() => {});

        const cupPayoutWalletConfig = getCupPayoutWalletConfig();
        const cupPayoutReadiness = checkCupPayoutReadiness(cupFinal);
        const cupPlannedTransfers = cupPayoutReadiness.ready
            ? computeCupPayoutTransfers(cupFinal)
            : [];

        const windowEndMs = Date.parse(eventWindowEndIso(windowStartIso));
        const [cupLive, cupFinality] = await Promise.all([
            computeAdminCollectorsCup({ chain }).catch(() => null),
            nowMs >= windowEndMs
                ? checkCutoffFinality(31).catch(() => ({
                      settled: false as const,
                      reason: "Could not reach TzKT to check window finality.",
                  }))
                : Promise.resolve({
                      settled: false as const,
                      reason: `Available after the window closes (${eventWindowEndIso(windowStartIso)}).`,
                  }),
        ]);

        // Compare each closed day's frozen result against a live recomputation.
        const drawComparisons: Record<
            number,
            {
                frozen: FrozenDrawResult;
                live: FrozenDrawResult | null;
                matches: boolean;
                diffs: string[];
            }
        > = {};

        const closedDays = Object.keys(results)
            .map((k) => Number.parseInt(k, 10))
            .sort((a, b) => a - b);

        for (const day of closedDays) {
            const frozen = results[day];
            const recomputed = await recomputeDayDrawAdmin(
                day,
                frozen.closedAt ?? null,
                chain,
            ).catch(() => ({
                result: null,
            }));
            const live = recomputed.result;
            const cmp = live
                ? compareDrawResults(live, frozen)
                : {
                      matches: false,
                      diffs: ["Live recomputation could not read the cutoff block."],
                  };
            drawComparisons[day] = {
                frozen,
                live,
                matches: cmp.matches,
                diffs: cmp.diffs,
            };
        }

        // Re-verify every stored ballot signature and compute tallies & payout readiness per award.
        const tallies: Partial<Record<GenuaryAwardId, JuryTallyResult>> = {};
        const ballotVerifications: Partial<Record<GenuaryAwardId, Record<string, boolean>>> = {};
        const shownBallots: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>> = {};
        const voted: Partial<Record<GenuaryAwardId, string[]>> = {};
        const sealed: GenuaryAwardId[] = [];
        const shortlist = grandShortlist({ picks, saves, jurors });
        const plannedPayouts: Partial<Record<GenuaryPayoutKey, PayoutTransfer[]>> = {
            cup: cupPlannedTransfers,
        };
        const payoutReadiness: Partial<Record<GenuaryAwardId, AwardPayoutReadiness>> = {};

        const forfeitList = Object.values(forfeits);
        const pendingGrandCarryoverTez = getPendingGrandCarryoverTez(
            results,
            picks,
            payouts,
            forfeitList,
        );
        const payoutWalletConfig = getPayoutWalletConfig();
        const payoutWallet = payoutWalletConfig.address;
        const payoutWalletError = payoutWalletConfig.error;

        for (const award of awards) {
            const awardBallotsMap = ballotsAll[award.id] ?? {};
            voted[award.id] = Object.keys(awardBallotsMap);
            if (
                isAwardSealed({
                    award,
                    nowMs,
                    ballots: awardBallotsMap,
                    jurors,
                    jurorEntries,
                    consoleWallet: session.address,
                })
            ) {
                sealed.push(award.id);
            } else {
                const verifiedMap: Record<string, boolean> = {};
                for (const [juror, b] of Object.entries(awardBallotsMap)) {
                    verifiedMap[juror] = verifyStoredBallotSignature(award.id, juror, b);
                }
                shownBallots[award.id] = awardBallotsMap;
                ballotVerifications[award.id] = verifiedMap;
                tallies[award.id] = computeJuryTally({
                    ballots: countableBallots(
                        award.id,
                        awardBallotsMap,
                        new Set(jurors),
                        (_award, juror) => verifiedMap[juror] === true,
                    ),
                    entries: filterEligibleAwardEntries(
                        chain.eligibleEntries,
                        award,
                        blockedSet,
                        ineligibleSet,
                        shortlist,
                    ),
                    ineligibleAddresses: ineligibleSet,
                });
            }

            const readiness = checkAwardPayoutReadiness(award, results, picks);
            payoutReadiness[award.id] = readiness;
            const hasActivePayout = Boolean(
                payouts[award.id] && payouts[award.id]?.status !== "cancelled",
            );
            const carryoverForAward =
                award.id !== "grand" && !hasActivePayout ? pendingGrandCarryoverTez : 0;
            plannedPayouts[award.id] = readiness.ready
                ? computeServerAwardTransfers(
                      award,
                      results,
                      picks,
                      chain.eligibleEntries,
                      forfeitList,
                      carryoverForAward,
                  )
                : [];
        }

        // Next action due for the Today screen.
        let nextAction = "No immediate action due";
        for (let d = 1; d <= 31; d++) {
            const cutoffMs = Date.parse(dayCutoffIso(d, windowStartIso));
            if (nowMs >= cutoffMs && !results[d]) {
                nextAction = `Add the Day ${d} draw result`;
                break;
            }
        }
        if (nextAction === "No immediate action due") {
            for (const a of awardsWithStatus) {
                if (a.votingOpen) {
                    nextAction = `${a.label} voting open`;
                    break;
                }
                if (
                    payoutReadiness[a.id]?.ready &&
                    (!payouts[a.id] || payouts[a.id]?.status === "cancelled")
                ) {
                    nextAction = `${a.label} payout ready`;
                    break;
                }
            }
        }

        return NextResponse.json({
            session,
            nowIso: now.toISOString(),
            windowStartIso,
            rehearsal,
            payoutWallet,
            payoutWalletError,
            cupPayoutWallet: cupPayoutWalletConfig.address,
            cupPayoutWalletError: cupPayoutWalletConfig.error,
            pendingGrandCarryoverTez,
            todayDay,
            nextAction,
            awards: awardsWithStatus,
            entries: eligibleEntries,
            prompts,
            themesPublished,
            freeEntries,
            results,
            forfeits,
            drawComparisons,
            ballots: shownBallots,
            voted,
            sealed,
            ballotVerifications,
            tallies,
            picks,
            payouts,
            payoutReadiness,
            plannedPayouts,
            cup: {
                live: cupLive,
                finalResult: cupFinal,
                finality: cupFinality,
                ineligible: cupIneligible,
                links: cupLinks,
                disqualified: cupDisqualified,
                excluded: cupExcluded,
                payoutReadiness: cupPayoutReadiness,
            },
            blocklist,
            effectiveBlocklist,
            ineligible,
            effectiveIneligible,
            jurors,
            jurorEntries,
            audit: sealAudit(
                audit,
                new Set(awards.filter((a) => sealed.includes(a.id)).map((a) => a.label)),
                awards.some((a) => a.id === "grand" && nowMs < Date.parse(a.votingStartIso)),
            ),
        });
    });
}
