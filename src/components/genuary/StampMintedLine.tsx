"use client";

import Link from "next/link";
import { useWallet } from "@/context/WalletContext";
import { GENUARY_DAYS } from "@/lib/genuary";
import { daysStamped } from "@/lib/genuary-stamp-progress";
import { StampArt } from "./StampArt";
import { useStampProgress } from "./useStampProgress";

/** What a mint earns on its collector's stamp card, read off the piece itself. */
export interface MintStamp {
    readonly day: number;
    readonly seed: string;
    /** Minted on the entry's own day. */
    readonly gold: boolean;
    /** Artists of the entry, whose own pieces earn no Collected stamp. */
    readonly artists: readonly string[];
}

/**
 * The stamp a mint just earned, on the piece's own page. The piece says all
 * that is needed to draw it, so it shows at once, ahead of the saved card.
 */
export function StampMintedLine({ stamp }: { stamp: MintStamp }) {
    const { address } = useWallet();
    const progress = useStampProgress(address);
    if (address && stamp.artists.includes(address)) return null;

    const { day, seed, gold } = stamp;
    let earned = `A stamp for Day ${day}.`;
    if (progress?.collected.includes(day)) earned = `Day ${day} is on your stamp card.`;
    else if (gold) earned = `Gold stamp: a Day ${day} piece, collected on Day ${day}.`;
    return (
        <div className="mt-3 flex items-center gap-4 rounded-md border border-genuary/40 bg-genuary-soft px-3 py-2.5 text-genuary-soft-foreground">
            <span className="block w-16 shrink-0 rounded-lg bg-[#15171b] p-1.5 sm:w-20">
                <StampArt
                    kind="collected"
                    day={day}
                    seed={seed}
                    gold={gold}
                    className="w-full duration-500 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-150"
                />
            </span>
            <p className="min-w-0 text-sm">
                <span className="block font-semibold">{earned}</span>
                {progress && (
                    <span className="block">
                        {daysStamped(progress, day)} of {GENUARY_DAYS} days on your stamp card.
                    </span>
                )}
                <Link
                    href={address ? `/genuary/stamps/${address}` : "/genuary/stamps"}
                    className="font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    See your card
                </Link>
                , where it settles within a few minutes.
            </p>
        </div>
    );
}
