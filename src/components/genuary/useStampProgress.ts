"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { mergeProgress, type StampProgress } from "@/lib/genuary-stamp-progress";

/**
 * Cards read since this tab opened. A mint is on its card at once, and the
 * answer below can be half a minute old, so the two are read together.
 */
const seen = new Map<string, StampProgress>();
const readers = new Set<() => void>();

export function rememberProgress(wallet: string, progress: StampProgress): StampProgress {
    const before = seen.get(wallet);
    const now = before ? mergeProgress(before, progress) : progress;
    seen.set(wallet, now);
    for (const reread of readers) reread();
    return now;
}

/** What this tab already knows of a wallet's card. */
export const knownProgress = (wallet: string | null): StampProgress | undefined =>
    wallet ? seen.get(wallet) : undefined;

function subscribe(reread: () => void) {
    readers.add(reread);
    return () => {
        readers.delete(reread);
    };
}

/** The days a wallet's stamp card holds: undefined while it is read, null when it can't be. */
export function useStampProgress(wallet: string | null): StampProgress | null | undefined {
    const [read, setRead] = useState<{ wallet: string; progress: StampProgress | null } | null>(
        null,
    );

    // A stamp that lands anywhere in this tab counts everywhere in it.
    const known = useSyncExternalStore(
        subscribe,
        useCallback(() => knownProgress(wallet), [wallet]),
        () => undefined,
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

    return read && read.wallet === wallet ? (known ?? read.progress) : undefined;
}
