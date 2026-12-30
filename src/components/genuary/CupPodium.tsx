import { Trophy } from "lucide-react";
import { CUP_SLOW } from "@/lib/genuary-cup-copy";
import { CupAddressDisplay } from "./CupAddressDisplay";

export interface CupPodiumEntry {
    readonly rank: 1 | 2 | 3;
    readonly wallet: string;
    readonly name: string | null;
    readonly totalFormatted: string;
}

const RANK_LABELS: Record<1 | 2 | 3, string> = {
    1: "1st",
    2: "2nd",
    3: "3rd",
};

/**
 * Placement inside the podium's own width (a container query), so it lays out
 * the same in the narrow Cup band and on the wide Cup page. 2nd and 3rd share
 * one height; 1st stands taller in the middle.
 */
const SLOT_ORDER: Record<1 | 2 | 3, string> = {
    1: "@lg:order-2 @lg:min-h-[168px]",
    2: "@lg:order-1 @lg:min-h-[132px]",
    3: "@lg:order-3 @lg:min-h-[132px]",
};

/**
 * Three-slot Collector's Cup podium rendered as an ordered list (1st, 2nd, 3rd
 * in DOM order for screen readers, visually arranged with 1st larger and
 * centered on tablet and desktop).
 */
export function CupPodium({
    entries,
    winnerWallet = null,
    className = "",
    unread = false,
}: {
    entries: readonly CupPodiumEntry[];
    winnerWallet?: string | null;
    className?: string;
    /** Every place is empty, because the board could not be read. */
    unread?: boolean;
}) {
    const byRank = new Map<1 | 2 | 3, CupPodiumEntry>();
    for (const entry of entries) {
        if (entry.rank === 1 || entry.rank === 2 || entry.rank === 3) {
            byRank.set(entry.rank, entry);
        }
    }
    const allEmpty = byRank.size === 0;
    const ranks: readonly (1 | 2 | 3)[] = [1, 2, 3];

    return (
        <div className={`@container ${className}`}>
            <ol
                aria-label="Top collectors podium"
                className="grid grid-cols-1 gap-3 @lg:grid-cols-[minmax(0,1fr)_minmax(0,1.18fr)_minmax(0,1fr)] @lg:items-end"
            >
                {ranks.map((rank) => {
                    const entry = byRank.get(rank);
                    const isFirst = rank === 1;
                    const isWinner = Boolean(
                        entry && winnerWallet && entry.wallet === winnerWallet,
                    );
                    const surface = !entry
                        ? "border-dashed border-border bg-background/40"
                        : isFirst
                          ? "border-genuary/45 bg-genuary-soft/35"
                          : "border-border bg-background/80";
                    return (
                        <li
                            key={rank}
                            className={`flex min-w-0 flex-col justify-between gap-3 rounded-xl border p-3 @md:p-4 ${SLOT_ORDER[rank]} ${surface}`}
                        >
                            <div className="flex items-center justify-between gap-2">
                                <span
                                    className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider ${
                                        isFirst ? "text-genuary" : "text-muted-foreground"
                                    }`}
                                >
                                    {isFirst && (
                                        <Trophy
                                            className="h-3.5 w-3.5 shrink-0"
                                            aria-hidden="true"
                                        />
                                    )}
                                    {RANK_LABELS[rank]}
                                </span>
                                {isWinner && (
                                    <span className="rounded border border-genuary/40 bg-genuary-soft px-1.5 py-0.5 text-[11px] font-semibold text-genuary-soft-foreground">
                                        Winner
                                    </span>
                                )}
                            </div>

                            {entry ? (
                                <div className="min-w-0 space-y-1">
                                    <div className="min-w-0">
                                        <CupAddressDisplay
                                            address={entry.wallet}
                                            name={entry.name}
                                            linkTarget="cup-wallet"
                                            withAvatar
                                        />
                                    </div>
                                    <p
                                        className={`font-mono font-bold tabular-nums text-foreground ${
                                            isFirst ? "text-lg" : "text-base"
                                        }`}
                                    >
                                        {entry.totalFormatted}
                                        <span className="xtz">&nbsp;XTZ</span>
                                    </p>
                                </div>
                            ) : (
                                <p className="font-mono text-sm font-medium text-muted-foreground">
                                    {unread ? "…" : "Open"}
                                </p>
                            )}
                        </li>
                    );
                })}
            </ol>

            {allEmpty && (
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                    {unread
                        ? CUP_SLOW
                        : "The board is wide open. Your first Genuary collect puts you on it."}
                </p>
            )}
        </div>
    );
}
