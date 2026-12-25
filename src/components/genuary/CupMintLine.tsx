"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Trophy } from "lucide-react";
import { useLive } from "@/components/LiveRefresh";
import { cupPreviewLine, cupSettledLine } from "@/lib/genuary-cup-copy";
import type { CupMintEffect } from "@/lib/genuary-cup-projection";
import type { OpenEntry } from "@/lib/genuary-cup-visibility";
import { useStampProgress } from "./useStampProgress";

async function fetchEffect(query: Record<string, string>): Promise<CupMintEffect | null> {
    try {
        const res = await fetch(`/api/genuary/cup/mint?${new URLSearchParams(query)}`, {
            cache: "no-store",
        });
        if (!res.ok) return null;
        return ((await res.json()) as { effect: CupMintEffect | null }).effect;
    } catch {
        return null;
    }
}

const LINK =
    "font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Where this mint would put the collector in the Collector's Cup, above the
 * Mint button. It opens on a line that is true for everybody, and falls back to
 * it whenever the standings cannot be read.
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
    const stamped =
        wallet !== null && (artists.includes(wallet) || progress?.collected.includes(entry.day));
    const [line, setLine] = useState<string | null>(null);
    const latest = useRef(0);

    const load = useCallback(async () => {
        const mine = ++latest.current;
        const effect = await fetchEffect(wallet ? { generator, wallet } : { generator });
        if (mine === latest.current) {
            setLine(effect ? cupPreviewLine(effect, wallet !== null) : null);
        }
    }, [generator, wallet]);

    useEffect(() => {
        setLine(null);
        void load();
        return () => {
            latest.current++;
        };
    }, [load]);
    useLive(() => void load(), 60);

    return (
        <div className="flex items-start gap-2.5 rounded-md border border-genuary/40 bg-genuary-soft px-3 py-2.5 text-genuary-soft-foreground">
            <Trophy className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div className="min-w-0 space-y-1">
                {/* Two lines from the start, so the mint button below holds still when the place lands. */}
                <p className="min-h-[2lh] text-sm font-semibold">
                    {line ?? "Every piece you collect moves you up the Collector's Cup."}
                </p>
                <p className="text-pretty text-xs">
                    <Link href="/genuary/cup" className={LINK}>
                        Collector&apos;s Cup
                    </Link>{" "}
                    estimate. Network fees count too.
                </p>
                <p className="text-pretty text-xs">
                    {stamped
                        ? `Day ${entry.day} is already on your `
                        : `You'll also get a ${entry.gold ? "gold " : ""}Day ${entry.day} stamp on your `}
                    <Link
                        href={wallet ? `/genuary/stamps/${wallet}` : "/genuary/stamps"}
                        className={LINK}
                    >
                        stamp card
                    </Link>
                    .
                </p>
            </div>
        </div>
    );
}

/** TzKT places a mint within seconds; a minute covers a slow block. */
const SETTLE_TRIES = 6;
const SETTLE_WAIT_MS = 10_000;

/** How the mint that just landed moved its collector, on the piece's own page. */
export function CupMintedLine({ generator, tokenId }: { generator: string; tokenId: string }) {
    const [line, setLine] = useState<string | null>(null);

    useEffect(() => {
        let live = true;
        let timer = 0;
        async function load(tries: number) {
            const effect = await fetchEffect({ generator, token: tokenId });
            if (!live) return;
            if (effect) setLine(cupSettledLine(effect));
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

    if (!line) return null;
    return (
        <p className="mt-3 flex items-center gap-4 rounded-md border border-genuary/40 bg-genuary-soft px-3 py-2.5 text-sm font-semibold text-genuary-soft-foreground">
            <Trophy className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
                <span className="block">{line}</span>
                <Link href="/genuary/cup" className={LINK}>
                    See the Collector&apos;s Cup
                </Link>
            </span>
        </p>
    );
}
