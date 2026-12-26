"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@/context/WalletContext";
import { type MintedStamp, stampCount } from "@/lib/genuary-stamp-progress";
import { StampArt } from "./StampArt";
import { countLine, STAMP_ON_ITS_WAY, StampLanding } from "./StampLanding";
import { knownProgress, rememberProgress, useStampProgress } from "./useStampProgress";

/** What a mint earns on its collector's stamp card, read off the piece itself. */
export interface MintStamp {
    readonly day: number;
    readonly seed: string;
    /** Minted on the entry's own day. */
    readonly gold: boolean;
    /** Artists of the entry, whose own pieces earn no Collected stamp. */
    readonly artists: readonly string[];
    /** The UTC date claiming opens, as `February 1`, or null once the event is over. */
    readonly opens: string | null;
}

/** The chain's indexer has the mint within seconds, or the page would not be here. */
const TRIES = 4;
const WAIT_MS = 3_000;

/**
 * The stamp a mint just won, on the piece's own page. The card is asked first,
 * so it never cheers for a day that was already stamped, and the stamp is on
 * the card by the time it comes down here.
 */
export function StampMintedLine({
    stamp,
    generator,
    tokenId,
}: {
    stamp: MintStamp;
    generator: string;
    tokenId: string;
}) {
    const { address } = useWallet();
    const progress = useStampProgress(address);
    // Undefined while the card is being asked, null when it could not answer.
    const [minted, setMinted] = useState<MintedStamp | null | undefined>(undefined);

    // A day stamped before this mint has nothing to wait for.
    const [stampedBefore] = useState(() => knownProgress(address)?.collected.includes(stamp.day));

    useEffect(() => {
        let live = true;
        let timer = 0;
        async function ask(tries: number) {
            const answer = await fetch("/api/genuary/stamps", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ generator, token: tokenId }),
            })
                .then((res) =>
                    res.ok ? (res.json() as Promise<{ minted: MintedStamp | null }>) : null,
                )
                .catch(() => null);
            if (!live) return;
            if (answer?.minted) {
                const now = answer.minted;
                setMinted({ ...now, progress: rememberProgress(now.wallet, now.progress) });
            } else if (tries > 1) {
                timer = window.setTimeout(() => void ask(tries - 1), WAIT_MS);
            } else setMinted(null);
        }
        void ask(TRIES);
        return () => {
            live = false;
            window.clearTimeout(timer);
        };
    }, [generator, tokenId]);

    const { day, seed, gold, opens } = stamp;
    if (address && stamp.artists.includes(address)) return null;
    if (minted === undefined && stampedBefore) return null;
    if (minted && !minted.earned) return null;
    // Without the card's word, only a day known to be open is worth a cheer.
    if (minted === null && (!progress || progress.collected.includes(day))) return null;

    const landed = minted !== undefined;
    // The page speaks to whoever minted, so the count is theirs unless another wallet is here.
    const theirs = minted && !minted.degraded && (!address || minted.wallet === address);
    const wallet = address ?? minted?.wallet;
    const count = theirs ? stampCount(minted.progress) : null;
    let under: string | null = null;
    if (minted === null || minted?.degraded) under = STAMP_ON_ITS_WAY;
    else if (count !== null && opens !== null) under = countLine(count, opens);

    return (
        <StampLanding
            stamp={
                landed ? (
                    <StampArt
                        kind="collected"
                        day={day}
                        seed={seed}
                        gold={gold}
                        className="w-full -rotate-6"
                    />
                ) : null
            }
            day={day}
            gold={gold}
            title={landed ? (gold ? "Gold stamp!" : "New stamp!") : null}
            under={under}
            wallet={wallet}
        />
    );
}
