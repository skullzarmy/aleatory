import { NextResponse, type NextRequest } from "next/server";
import { secondsUntilNextUtcMidnight } from "@/lib/genuary-store";

/**
 * Sets dynamic edge cache headers on `/genuary` with `s-maxage` capped at the
 * seconds remaining until the next UTC midnight so newly revealed daily prompts
 * appear promptly at 00:00 UTC without serving stale pre-midnight HTML.
 */
export function proxy(_request: NextRequest) {
    const res = NextResponse.next();
    const sMaxAge = Math.min(60, secondsUntilNextUtcMidnight());
    res.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    res.headers.set(
        "Netlify-CDN-Cache-Control",
        `public, s-maxage=${sMaxAge}, stale-while-revalidate=300, durable`,
    );
    res.headers.set("Netlify-Cache-Tag", "genuary");
    res.headers.set("Netlify-Vary", "query");
    return res;
}

export const config = {
    matcher: ["/genuary"],
};
