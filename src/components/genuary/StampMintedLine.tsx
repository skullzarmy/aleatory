"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@/context/WalletContext";
import { starPath } from "@/lib/genuary-stamp-art";
import { type MintedStamp, stampCount, STAMPS_TO_CLAIM } from "@/lib/genuary-stamp-progress";
import { ALBUM, ALBUM_LINK } from "./album";
import { StampArt, StampSlot } from "./StampArt";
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

const STAR = starPath(50, 50, 48);
/** Where each star flies as the stamp lands, in stamp widths from its middle. */
const BURST = Array.from({ length: 12 }, (_, i) => {
    const angle = (i / 12) * Math.PI * 2 + (i % 2 ? 0.2 : 0);
    const reach = i % 2 ? 85 : 110;
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, turn: i % 2 ? 200 : -160 };
});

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
    if (minted === null || minted?.degraded) under = "It'll be on your card in a minute.";
    else if (count !== null && opens !== null) {
        const left = STAMPS_TO_CLAIM - count;
        if (left > 0) under = `${left} more and you earn a free commemorative NFT!`;
        else if (left === 0) {
            under = `You earned a free commemorative NFT! Come back ${opens} to claim it.`;
        } else under = `${count} stamps and counting.`;
    }

    return (
        <div
            className={`mt-4 flex items-center gap-5 overflow-hidden rounded-xl bg-[radial-gradient(24rem_18rem_at_20%_50%,#7a2c1a,transparent)] p-5 ${ALBUM}`}
        >
            <span className="relative block w-32 shrink-0 [container-type:inline-size] sm:w-40">
                {landed ? (
                    <>
                        {BURST.map(({ x, y, turn }, i) => (
                            <svg
                                key={i}
                                aria-hidden
                                viewBox="0 0 100 100"
                                className="claim-burst pointer-events-none absolute left-1/2 top-1/2 w-[14cqw]"
                                style={
                                    {
                                        "--x": `${x}cqw`,
                                        "--y": `${y}cqw`,
                                        "--turn": `${turn}deg`,
                                    } as React.CSSProperties
                                }
                            >
                                <path d={STAR} fill={gold ? "#f7d774" : "#ff8f70"} />
                            </svg>
                        ))}
                        <span className="claim-land relative block">
                            <StampArt
                                kind="collected"
                                day={day}
                                seed={seed}
                                gold={gold}
                                className="w-full -rotate-6"
                            />
                        </span>
                    </>
                ) : (
                    <span className="block motion-safe:animate-pulse">
                        <StampSlot day={day} tone="today" sealed={false} />
                    </span>
                )}
            </span>
            <div className={`min-w-0 ${landed ? "" : "invisible"}`}>
                <p className="text-balance text-3xl font-bold leading-tight sm:text-4xl">
                    {gold ? "Gold stamp!" : "New stamp!"}
                </p>
                {under && (
                    <p className="mt-1 text-pretty text-base font-semibold sm:text-lg">{under}</p>
                )}
                <Link
                    href={wallet ? `/genuary/stamps/${wallet}` : "/genuary/stamps"}
                    className={ALBUM_LINK}
                >
                    See my card
                </Link>
            </div>
        </div>
    );
}
