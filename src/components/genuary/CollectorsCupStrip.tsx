import Link from "next/link";
import { Trophy } from "lucide-react";
import {
    activeCupWinner,
    type CupCountResult,
    type CupFinalResult,
} from "@/lib/genuary-cup-core.mjs";
import { CUP_PRIZE } from "@/lib/genuary-cup-copy";
import { formatTezFixed, shortAddress } from "@/lib/utils";
import { ALBUM, ALBUM_BUTTON } from "./album";
import { CupStakes } from "./CupStakes";

/**
 * Compact Collector's Cup strip shown directly under the Today and Closing
 * cards on `/genuary` during and after the event, gated by `isCupVisible()`.
 */
export function CollectorsCupStrip({
    count,
    finalResult,
    nameMap,
    live,
}: {
    count: CupCountResult;
    finalResult: CupFinalResult | null;
    nameMap: ReadonlyMap<string, string>;
    /** Collects still count. */
    live: boolean;
}) {
    const winner = finalResult ? activeCupWinner(finalResult) : null;
    const leader = count.standings[0] ?? null;

    let statusText: string;
    if (finalResult && winner) {
        const winnerLabel = nameMap.get(winner.wallet) || shortAddress(winner.wallet);
        statusText = `${winnerLabel} won the Collector's Cup.`;
    } else if (leader) {
        const leaderLabel = nameMap.get(leader.wallet) || shortAddress(leader.wallet);
        statusText = `${leaderLabel} is ${live ? "winning" : "in the lead"} with ${formatTezFixed(Number(leader.totalMutez))} tez.`;
    } else {
        statusText = "The lead is wide open. Take it!";
    }

    return (
        <aside aria-label="Collector's Cup status" className="mx-auto max-w-7xl px-4 pt-4">
            <div
                className={`flex flex-col gap-4 rounded-2xl bg-[radial-gradient(30rem_14rem_at_10%_50%,#7a2c1a,transparent)] px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8 ${ALBUM}`}
            >
                <div className="flex min-w-0 items-center gap-5">
                    <Trophy
                        className="hidden h-16 w-16 shrink-0 text-[#f7d774] sm:block"
                        strokeWidth={1.5}
                        aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-2">
                        {live ? (
                            <CupStakes large />
                        ) : (
                            <p className="text-xl font-bold">Collector&apos;s Cup · {CUP_PRIZE}</p>
                        )}
                        <p className="text-base text-[#d5d9e2]">{statusText}</p>
                    </div>
                </div>
                <Link href="/genuary/cup" className={`shrink-0 ${ALBUM_BUTTON}`}>
                    {live ? "See the race" : "See the leaderboard"}
                </Link>
            </div>
        </aside>
    );
}
