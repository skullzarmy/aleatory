"use client";

import { useEffect, useState } from "react";
import { mergeProgress, type StampProgress } from "@/lib/genuary-stamp-progress";

/**
 * Cards read since this tab opened. A mint is on its card at once, and the
 * answer below can be half a minute old, so the two are read together.
 */
const seen = new Map<string, StampProgress>();

export function rememberProgress(wallet: string, progress: StampProgress): StampProgress {
    const before = seen.get(wallet);
    const now = before ? mergeProgress(before, progress) : progress;
    seen.set(wallet, now);
    return now;
}

/** What this tab already knows of a wallet's card. */
export const knownProgress = (wallet: string | null): StampProgress | undefined =>
    wallet ? seen.get(wallet) : undefined;

/** The days a wallet's stamp card holds: undefined while it is read, null when it can't be. */
export function useStampProgress(wallet: string | null): StampProgress | null | undefined {
    const [read, setRead] = useState<{ wallet: string; progress: StampProgress | null } | null>(
        null,
    );

    useEffect(() => {
        if (!wallet) return;
        let live = true;
        fetch(`/api/genuary/stamps?wallet=${wallet}`)
            .then((res) =>
                res.ok ? (res.json() as Promise<StampProgress & { degraded: boolean }>) : null,
            )
            // A mark that undercounts is worse than one that waits.
            .then((p) => (p && !p.degraded ? rememberProgress(wallet, p) : null))
            .catch(() => null)
            .then((progress) => {
                if (live) setRead({ wallet, progress });
            });
        return () => {
            live = false;
        };
    }, [wallet]);

    return read && read.wallet === wallet ? read.progress : undefined;
}
