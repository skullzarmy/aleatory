"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@/context/WalletContext";
import { mergeProgress, stampCount, type StampProgress } from "@/lib/genuary-stamp-progress";
import { useStampProgress } from "./useStampProgress";

const WAIT_MS = 4_000;
const TRIES = 30;

/**
 * Draws a card again for its owner while this tab knows of a stamp the page
 * doesn't show. A stamp is on the card the moment it is earned, and the page
 * can come from the CDN, which holds it a minute.
 */
export function StampSync({ wallet, shown }: { wallet: string; shown: StampProgress }) {
    const router = useRouter();
    const { address } = useWallet();
    const known = useStampProgress(address === wallet ? wallet : null);
    const count = stampCount(shown);
    const missing = known ? stampCount(mergeProgress(known, shown)) - count : 0;
    const tries = useRef(0);

    useEffect(() => {
        if (missing <= 0) return;
        tries.current = 0;
        router.refresh();
        const timer = window.setInterval(() => {
            tries.current += 1;
            if (tries.current >= TRIES) window.clearInterval(timer);
            router.refresh();
        }, WAIT_MS);
        return () => window.clearInterval(timer);
    }, [missing, router]);

    return null;
}
