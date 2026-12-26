"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Trophy } from "lucide-react";
import { useLive } from "@/components/LiveRefresh";
import { type CupLine, cupPreviewLine, cupSettledLine } from "@/lib/genuary-cup-copy";
import type { CupMintEffect } from "@/lib/genuary-cup-projection";
import type { OpenEntry } from "@/lib/genuary-cup-visibility";
import { ALBUM, ALBUM_FOCUS, ALBUM_LINK } from "./album";
import { CupStakes } from "./CupStakes";
import { StampArt, StampSlot } from "./StampArt";
import { useStampProgress } from "./useStampProgress";

/** Longer than the gap the server keeps between two looks at a mint to come. */
const TURN_MS = 1_500;

async function fetchEffect(
    query: Record<string, string>,
    tries = 1,
): Promise<CupMintEffect | null> {
    try {
        const res = await fetch(`/api/genuary/cup/mint?${new URLSearchParams(query)}`, {
            cache: "no-store",
        });
        if (res.status === 429 && tries > 1) {
            await new Promise((resolve) => setTimeout(resolve, TURN_MS));
            return fetchEffect(query, tries - 1);
        }
        if (!res.ok) return null;
        return ((await res.json()) as { effect: CupMintEffect | null }).effect;
    } catch {
        return null;
    }
}

/** A small heading that names what is being won, and opens it. */
const NAME = `inline-flex min-h-[24px] items-center rounded font-mono text-[11px] font-semibold uppercase tracking-wider text-[#ffb7a4] underline underline-offset-4 hover:text-white ${ALBUM_FOCUS}`;

/**
 * What this mint wins, above the Mint button: a stamp, and a place in the
 * Collector's Cup. Each is only shown when it is true for the wallet that is
 * here. The Cup's prize is there from the start, and the place joins it once the
 * standings are read.
 */
export function CupMintLine({
    generator,
    artists,
    wallet,
    entry,
}: {
    generator: string;
    /** Artists of the entry, whose own pieces earn no Collected stamp. */
    artists: readonly string[];
    wallet: string | null;
    entry: OpenEntry;
}) {
    const progress = useStampProgress(wallet);
    const reading = wallet !== null && progress === undefined;
    const stamps =
        wallet === null ||
        (!artists.includes(wallet) &&
            (reading || (progress !== null && !progress?.collected.includes(entry.day))));
    const [cup, setCup] = useState<CupLine | null>(null);
    const latest = useRef(0);

    const load = useCallback(async () => {
        const mine = ++latest.current;
        const effect = await fetchEffect(wallet ? { generator, wallet } : { generator }, 4);
        if (mine === latest.current) setCup(effect ? cupPreviewLine(effect) : null);
    }, [generator, wallet]);

    useEffect(() => {
        setCup(null);
        void load();
        return () => {
            latest.current++;
        };
    }, [load]);
    useLive(() => void load(), 60);

    return (
        <div
            className={`rounded-xl bg-[radial-gradient(16rem_12rem_at_18%_20%,#7a2c1a,transparent)] ${ALBUM}`}
        >
            {stamps && (
                <div className="flex items-center gap-4 border-b border-white/20 px-4 pb-4 pt-3">
                    <span className="-mt-6 block w-28 shrink-0">
                        {reading ? (
                            <StampSlot day={entry.day} tone="open" sealed={false} />
                        ) : (
                            <StampArt
                                kind="collected"
                                day={entry.day}
                                seed={generator}
                                gold={entry.gold}
                                className="w-full -rotate-6 motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:duration-300"
                            />
                        )}
                    </span>
                    <div className={`min-w-0 ${reading ? "invisible" : ""}`}>
                        <p className="text-balance text-xl font-bold leading-tight">
                            {entry.gold
                                ? "Mint this today and earn a gold stamp!"
                                : `Mint this and earn the Day ${entry.day} stamp!`}
                        </p>
                        <Link
                            href={wallet ? `/genuary/stamps/${wallet}` : "/genuary/stamps"}
                            className={`mt-1 ${NAME}`}
                        >
                            {wallet ? "See my card" : "Start my card"}
                        </Link>
                    </div>
                </div>
            )}
            <div className="p-4">
                {/* A mint that doesn't count has no prize to talk about. */}
                {cup?.racing !== false && <CupStakes />}
                {/* Room for two lines, so the mint button below holds still when the place lands. */}
                <div className="mt-2 min-h-[2.75rem] text-base leading-snug">
                    {cup && <p className="text-balance font-bold text-[#ffd9a0]">{cup.line}</p>}
                    {cup?.under && <p className="text-[#d5d9e2]">{cup.under}</p>}
                </div>
                <Link
                    href="/genuary/cup"
                    title="Places are an estimate. Network fees count too."
                    className={`mt-1 ${NAME}`}
                >
                    Collector&apos;s Cup
                    <span className="sr-only">
                        . Places are an estimate. Network fees count too.
                    </span>
                </Link>
            </div>
        </div>
    );
}

/** TzKT places a mint within seconds; a minute covers a slow block. */
const SETTLE_TRIES = 6;
const SETTLE_WAIT_MS = 10_000;

/** Where the mint that just landed put its collector, on the piece's own page. */
export function CupMintedLine({ generator, tokenId }: { generator: string; tokenId: string }) {
    const [cup, setCup] = useState<CupLine | null>(null);

    useEffect(() => {
        let live = true;
        let timer = 0;
        async function load(tries: number) {
            const effect = await fetchEffect({ generator, token: tokenId });
            if (!live) return;
            if (effect) setCup(cupSettledLine(effect));
            else if (tries > 1) {
                timer = window.setTimeout(() => void load(tries - 1), SETTLE_WAIT_MS);
            }
        }
        void load(SETTLE_TRIES);
        return () => {
            live = false;
            window.clearTimeout(timer);
        };
    }, [generator, tokenId]);

    if (!cup) return null;
    return (
        <div
            className={`mt-4 flex items-center gap-5 rounded-xl bg-[radial-gradient(24rem_18rem_at_15%_50%,#5c3a12,transparent)] p-5 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500 ${ALBUM}`}
        >
            <Trophy
                className="h-16 w-16 shrink-0 text-[#f7d774] sm:h-24 sm:w-24"
                strokeWidth={1.5}
                aria-hidden
            />
            <div className="min-w-0 space-y-2">
                <CupStakes />
                <p className="text-balance text-xl font-bold leading-tight text-[#ffd9a0] sm:text-2xl">
                    {cup.line}
                </p>
                {cup.under && <p className="text-base text-[#d5d9e2]">{cup.under}</p>}
                <Link href="/genuary/cup" className={ALBUM_LINK}>
                    See the Collector&apos;s Cup
                </Link>
            </div>
        </div>
    );
}
