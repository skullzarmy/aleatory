import Link from "next/link";
import { Trophy } from "lucide-react";
import {
    activeCupWinner,
    type CupCountResult,
    type CupFinalResult,
} from "@/lib/genuary-cup-core.mjs";
import { formatTezFixed, shortAddress } from "@/lib/utils";

/**
 * Compact Collector's Cup strip shown directly under the Today and Closing
 * cards on `/genuary` during and after the event, gated by `isCupVisible()`.
 */
export function CollectorsCupStrip({
    count,
    finalResult,
    nameMap,
}: {
    count: CupCountResult;
    finalResult: CupFinalResult | null;
    nameMap: ReadonlyMap<string, string>;
}) {
    const winner = finalResult ? activeCupWinner(finalResult) : null;
    const leader = count.standings[0] ?? null;

    let statusText: string;
    if (finalResult && winner) {
        const winnerLabel = nameMap.get(winner.wallet) || shortAddress(winner.wallet);
        statusText = `${winnerLabel} won the Collector's Cup.`;
    } else if (leader) {
        const leaderLabel = nameMap.get(leader.wallet) || shortAddress(leader.wallet);
        statusText = `Leading: ${leaderLabel} · ${formatTezFixed(Number(leader.totalMutez))} ꜩ`;
    } else {
        statusText = "The board is wide open. Your first Genuary collect puts you on it.";
    }

    return (
        <aside aria-label="Collector's Cup status" className="mx-auto max-w-7xl px-4 pt-4">
            <div className="flex flex-col gap-3 rounded-xl border border-genuary/30 bg-genuary-soft px-5 py-3.5 text-genuary-soft-foreground sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-foreground">
                        <Trophy
                            className="h-4 w-4 shrink-0 text-genuary-soft-foreground"
                            aria-hidden="true"
                        />
                        <span>Collector&apos;s Cup · 400 XTZ</span>
                    </span>
                    <span className="text-genuary-soft-foreground">{statusText}</span>
                </div>
                <Link
                    href="/genuary/cup"
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-md bg-genuary px-4 py-2 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                    See the leaderboard
                </Link>
            </div>
        </aside>
    );
}
