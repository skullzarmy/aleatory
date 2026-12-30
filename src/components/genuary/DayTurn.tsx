"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useLive } from "@/components/LiveRefresh";

const utcDate = (ms: number) => Math.floor(ms / 86_400_000);

/**
 * Refreshes a Genuary page left open when its UTC day turns. Open pages look
 * every ten seconds from the moment each was loaded, which spreads their
 * refreshes across the ten seconds after midnight.
 */
export function DayTurn({
    nowIso,
}: {
    /** The event's clock when the page rendered. */ nowIso: string;
}) {
    const router = useRouter();
    const rendered = Date.parse(nowIso);
    // The visitor's own clock may be wrong, so only the time passed comes from it.
    const offset = useRef(0);
    useEffect(() => {
        offset.current = rendered - Date.now();
    }, [rendered]);
    useLive(() => {
        if (utcDate(Date.now() + offset.current) > utcDate(rendered)) router.refresh();
    }, 10);
    return null;
}
