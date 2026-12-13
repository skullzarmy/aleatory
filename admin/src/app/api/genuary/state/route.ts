import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import { recomputeDayDrawAdmin, scanChainEntries } from "@/lib/genuary-chain";
import {
    GENUARY_AWARDS,
    getAllBallots,
    getAllDrawResults,
    getAllFreeEntries,
    getAllPayouts,
    getAllPicks,
    getAllPrompts,
    getAuditLog,
    getBlocklistAdditions,
    getGenuaryNow,
    getJurors,
    type GenuaryAwardId,
} from "@/lib/genuary-store";
import {
    computeAwardPayoutTransfers,
    computeJuryTally,
    type FrozenDrawResult,
    type JuryTallyResult,
    type PayoutTransfer,
} from "@/lib/genuary-draw-core.mjs";

export const dynamic = "force-dynamic";

const START_MS = Date.parse("2027-01-01T00:00:00Z");
const END_MS = Date.parse("2027-02-01T00:00:00Z");

function currentUtcDay(now: Date): number | null {
    const ms = now.getTime();
    if (ms < START_MS || ms >= END_MS) return null;
    return Math.min(31, Math.floor((ms - START_MS) / 86_400_000) + 1);
}

function awardVotingOpen(award: (typeof GENUARY_AWARDS)[number], nowMs: number): boolean {
    return nowMs >= Date.parse(award.votingStartIso) && nowMs < Date.parse(award.votingEndIso);
}

export async function GET() {
    const session = await getSessionFromCookies();
    if (!session) {
        return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    const now = getGenuaryNow();
    const nowMs = now.getTime();
    const todayDay = currentUtcDay(now);

    const [chain, ballotsAll] = await Promise.all([
        scanChainEntries().catch(() => ({
            factories: [] as string[],
            publishedEntries: [],
            eligibleEntries: [],
        })),
        getAllBallots(),
    ]);

    const awardsWithStatus = GENUARY_AWARDS.map((a) => ({
        ...a,
        votingOpen: awardVotingOpen(a, nowMs),
    }));

    // Jurors only ever receive Ballot screen data and their own submitted ballots.
    if (session.role === "juror") {
        const myBallots: Partial<Record<GenuaryAwardId, unknown>> = {};
        for (const a of GENUARY_AWARDS) {
            const mine = ballotsAll[a.id]?.[session.address];
            if (mine) myBallots[a.id] = mine;
        }
        return NextResponse.json({
            session,
            nowIso: now.toISOString(),
            todayDay,
            awards: awardsWithStatus,
            entries: chain.eligibleEntries,
            myBallots,
        });
    }

    // Full admin state.
    const [prompts, freeEntries, results, picks, payouts, blocklist, jurors, audit] =
        await Promise.all([
            getAllPrompts(),
            getAllFreeEntries(),
            getAllDrawResults(),
            getAllPicks(),
            getAllPayouts(),
            getBlocklistAdditions(),
            getJurors(),
            getAuditLog(),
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
        const recomputed = await recomputeDayDrawAdmin(day, frozen.closedAt, chain).catch(() => ({
            result: null,
        }));
        const live = recomputed.result;
        const diffs: string[] = [];
        if (!live) {
            diffs.push("Live recomputation could not read the cutoff block.");
        } else {
            if (live.seedBlock.hash !== frozen.seedBlock.hash) {
                diffs.push(
                    `Seed block hash differs (${frozen.seedBlock.hash} vs ${live.seedBlock.hash})`,
                );
            }
            if (live.digest !== frozen.digest) {
                diffs.push(`Digest differs (${frozen.digest} vs ${live.digest})`);
            }
            if (live.winner !== frozen.winner) {
                diffs.push(
                    `Winner differs (${frozen.winner ?? "none"} vs ${live.winner ?? "none"})`,
                );
            }
            if (JSON.stringify(live.eligible) !== JSON.stringify(frozen.eligible)) {
                diffs.push(
                    `Eligible entrant list differs (${frozen.eligible.length} frozen vs ${live.eligible.length} live)`,
                );
            }
        }
        drawComparisons[day] = {
            frozen,
            live,
            matches: diffs.length === 0,
            diffs,
        };
    }

    // Jury tallies and computed payout transfer plans per award.
    const creatorsByGenerator: Record<string, string[]> = {};
    for (const e of chain.eligibleEntries) {
        creatorsByGenerator[e.address] = e.creators;
    }

    const tallies: Partial<Record<GenuaryAwardId, JuryTallyResult>> = {};
    const plannedPayouts: Partial<Record<GenuaryAwardId, PayoutTransfer[]>> = {};

    for (const award of GENUARY_AWARDS) {
        const awardEntries = chain.eligibleEntries.filter(
            (e) => e.day >= award.startDay && e.day <= award.endDay,
        );
        const awardBallots = Object.entries(ballotsAll[award.id] ?? {}).map(([juror, b]) => ({
            juror,
            ranking: b.ranking,
            conflicts: b.conflicts,
        }));
        tallies[award.id] = computeJuryTally({ ballots: awardBallots, entries: awardEntries });
        plannedPayouts[award.id] = computeAwardPayoutTransfers({
            award: award.id,
            startDay: award.startDay,
            endDay: award.endDay,
            prizeTez: award.prizeTez,
            resultsByDay: results,
            pick: picks[award.id] ?? null,
            creatorsByGenerator,
        });
    }

    // Next action due for the Today screen.
    let nextAction = "No immediate action due";
    for (let d = 1; d <= 31; d++) {
        const cutoffMs = Date.UTC(2027, 0, d + 1, 0, 0, 0);
        if (nowMs >= cutoffMs && !results[d]) {
            nextAction = `Close Day ${d}`;
            break;
        }
    }
    if (nextAction === "No immediate action due") {
        for (const a of awardsWithStatus) {
            if (a.votingOpen) {
                nextAction = `${a.label} voting open`;
                break;
            }
            if (picks[a.id] && !payouts[a.id]) {
                nextAction = `${a.label} payout ready`;
                break;
            }
        }
    }

    return NextResponse.json({
        session,
        nowIso: now.toISOString(),
        todayDay,
        nextAction,
        awards: awardsWithStatus,
        entries: chain.eligibleEntries,
        prompts,
        freeEntries,
        results,
        drawComparisons,
        ballots: ballotsAll,
        tallies,
        picks,
        payouts,
        plannedPayouts,
        blocklist,
        jurors,
        audit,
    });
}
