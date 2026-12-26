import { NextResponse, type NextRequest } from "next/server";
import { stampCardTag } from "@/lib/genuary-stamp-progress";

/** Mirrors `isRehearsalAllowed()` in `src/lib/genuary-store.ts`. */
function isRehearsalContext(): boolean {
    if (process.env.NEXT_PUBLIC_TEZOS_NETWORK?.trim().toLowerCase() !== "shadownet") return false;
    const ctx = process.env.GENUARY_DEPLOY_CONTEXT?.trim().toLowerCase();
    return ctx === "production" || ctx === "deploy-preview" || ctx === "branch-deploy";
}

function secondsUntilNextUtcMidnight(): number {
    const raw = isRehearsalContext() ? process.env.GENUARY_REHEARSAL_DATE?.trim() : undefined;
    const ms = raw ? Date.parse(raw) : Number.NaN;
    const now = Number.isFinite(ms) ? new Date(ms) : new Date();
    const nextMidnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
        0,
        0,
        0,
    );
    return Math.max(1, Math.floor((nextMidnight - now.getTime()) / 1000));
}

/**
 * Sets dynamic edge cache headers and `Netlify-Cache-Tag: genuary` on `/genuary`
 * and all public Genuary data/draw/log endpoints so a console write purges them
 * together and `s-maxage` never crosses 00:00 UTC.
 */
export function proxy(request: NextRequest) {
    const res = NextResponse.next();
    const sMaxAge = Math.min(60, secondsUntilNextUtcMidnight());
    res.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    res.headers.set(
        "Netlify-CDN-Cache-Control",
        `public, s-maxage=${sMaxAge}, stale-while-revalidate=300, durable`,
    );
    // A stamp card can be cleared alone, the moment its owner earns something.
    const card = /^\/genuary\/stamps\/([1-9A-HJ-NP-Za-km-z]{36})(?:\/|$)/.exec(
        request.nextUrl.pathname,
    );
    res.headers.set("Netlify-Cache-Tag", card ? `genuary,${stampCardTag(card[1])}` : "genuary");
    res.headers.set("Netlify-Vary", "query");
    return res;
}

export const config = {
    matcher: [
        "/genuary",
        "/genuary/rules",
        "/genuary/cup",
        "/genuary/cup/:path*",
        "/genuary/draw/:path*",
        "/genuary/theater",
        "/genuary/theater/:path*",
        "/genuary/stamps",
        "/genuary/stamps/:path*",
        "/genuary/wrapped",
        "/genuary/wrapped/:path*",
        "/genuary/changes",
        "/genuary/blocklist.json",
        "/genuary/ineligible.json",
    ],
};
