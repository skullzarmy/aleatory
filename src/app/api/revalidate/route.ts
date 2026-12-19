import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { invalidateCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

const TAG_RE = /^[a-z0-9][a-z0-9:_-]{0,63}$/i;
const MAX_TAGS = 20;

function tokensMatch(provided: string, expected: string): boolean {
    const a = createHash("sha256").update(provided, "utf8").digest();
    const b = createHash("sha256").update(expected, "utf8").digest();
    return timingSafeEqual(a, b);
}

function extractBearerToken(request: Request): string {
    const auth = request.headers.get("authorization")?.trim() ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(auth);
    return match ? match[1].trim() : "";
}

/**
 * On-demand cache tag purge endpoint (`POST /api/revalidate`).
 * Authorized by `Authorization: Bearer <token>` matching `process.env.REVALIDATE_TOKEN`.
 * Clears in-process / Redis cache keys and invokes Netlify's cache purge API when configured.
 */
export async function POST(request: Request) {
    const expected = process.env.REVALIDATE_TOKEN?.trim();
    const provided = extractBearerToken(request);

    if (!expected || !provided || !tokensMatch(provided, expected)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: { tags?: unknown };
    try {
        body = (await request.json()) as { tags?: unknown };
    } catch {
        return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    if (!Array.isArray(body.tags) || body.tags.length === 0 || body.tags.length > MAX_TAGS) {
        return NextResponse.json(
            { error: "Provide a non-empty tags array (max 20)." },
            { status: 400 },
        );
    }

    const tags: string[] = [];
    for (const raw of body.tags) {
        if (typeof raw !== "string" || !TAG_RE.test(raw.trim())) {
            return NextResponse.json({ error: "Invalid cache tag format." }, { status: 400 });
        }
        const tag = raw.trim();
        if (!tags.includes(tag)) tags.push(tag);
    }

    // Clear relevant in-process/Redis cache entries immediately.
    if (tags.includes("catalog") || tags.includes("home")) {
        invalidateCache("home:data");
    }
    if (tags.includes("catalog") || tags.includes("explore")) {
        invalidateCache("catalog:true:true");
        invalidateCache("feed:mints:live");
    }
    if (tags.includes("genuary")) {
        invalidateCache("genuary:entries:all");
    }

    const siteId = process.env.NETLIFY_SITE_ID?.trim();
    const netlifyToken = process.env.NETLIFY_PURGE_TOKEN?.trim();

    if (!siteId || !netlifyToken) {
        return NextResponse.json({
            purged: true,
            tags,
            edgePurged: false,
            note: "Edge cache purge is not configured; set NETLIFY_SITE_ID and NETLIFY_PURGE_TOKEN to enable it.",
        });
    }

    try {
        const res = await fetch("https://api.netlify.com/api/v1/purge", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${netlifyToken}`,
            },
            body: JSON.stringify({
                site_id: siteId,
                cache_tags: tags,
            }),
            signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) {
            return NextResponse.json(
                { error: "Netlify purge API request failed", status: res.status },
                { status: 502 },
            );
        }
    } catch {
        return NextResponse.json({ error: "Netlify purge API unreachable" }, { status: 502 });
    }

    return NextResponse.json({ purged: true, tags, edgePurged: true });
}
