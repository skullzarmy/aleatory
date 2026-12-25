"use client";

import { useEffect, useState } from "react";
import type { StampProgress } from "@/lib/genuary-stamp-progress";

/** The days a wallet's stamp card holds, or null until they are known. */
export function useStampProgress(wallet: string | null): StampProgress | null {
    const [read, setRead] = useState<{ wallet: string; progress: StampProgress } | null>(null);

    useEffect(() => {
        if (!wallet) return;
        let live = true;
        fetch(`/api/genuary/stamps?wallet=${wallet}`)
            .then((res) =>
                res.ok ? (res.json() as Promise<StampProgress & { degraded: boolean }>) : null,
            )
            .then((progress) => {
                // A mark that undercounts is worse than one that waits.
                if (live && progress && !progress.degraded) setRead({ wallet, progress });
            })
            .catch(() => {
                /* the mark stays off until the next visit */
            });
        return () => {
            live = false;
        };
    }, [wallet]);

    return read && read.wallet === wallet ? read.progress : null;
}
