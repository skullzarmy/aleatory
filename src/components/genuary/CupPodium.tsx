import { Trophy } from "lucide-react";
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

const SLOT_LAYOUT: Record<1 | 2 | 3, string> = {
    1: "sm:order-2 sm:min-h-[168px] border-genuary/45 bg-genuary-soft/35",
    2: "sm:order-1 sm:min-h-[138px] border-border bg-background/80",
    3: "sm:order-3 sm:min-h-[122px] border-border bg-background/80",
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
    unit = "tez",
}: {
    entries: readonly CupPodiumEntry[];
    winnerWallet?: string | null;
    className?: string;
    /** Currency label after each total, e.g. "XTZ" on `/genuary`. */
    unit?: string;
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
        <div className={className}>
            <ol
                aria-label="Top collectors podium"
                className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1.18fr_1fr] sm:items-end"
            >
                {ranks.map((rank) => {
                    const entry = byRank.get(rank);
                    const isFirst = rank === 1;
                    const isWinner = Boolean(
                        entry && winnerWallet && entry.wallet === winnerWallet,
                    );
                    return (
                        <li
                            key={rank}
                            className={`flex flex-col justify-between gap-3 rounded-xl border p-4 ${SLOT_LAYOUT[rank]}`}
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
                                        {entry.totalFormatted} {unit}
                                    </p>
                                </div>
                            ) : (
                                <p className="font-mono text-sm font-medium text-muted-foreground">
                                    Open
                                </p>
                            )}
                        </li>
                    );
                })}
            </ol>

            {allEmpty && (
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                    The board is wide open. Your first Genuary collect puts you on it.
                </p>
            )}
        </div>
    );
}
