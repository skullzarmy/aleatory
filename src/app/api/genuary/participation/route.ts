import { NextResponse } from "next/server";
import { fetchGenuaryEntries } from "@/lib/genuary-chain";
import {
    getAllDrawResults,
    getGenuaryNow,
    getGenuaryWindowStartIso,
    safePublicRead,
} from "@/lib/genuary-store";
import { computeParticipation, resolveTezosInput } from "@/lib/genuary-streaks";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? "";

    const resolved = await resolveTezosInput(q);
    if (!resolved.ok) {
        return NextResponse.json(
            { ok: false, reason: resolved.reason },
            { status: resolved.reason === "invalid" ? 400 : 404 },
        );
    }

    const [snapshot, { data: results }, now] = await Promise.all([
        fetchGenuaryEntries().catch(() => ({ factories: [], entries: [], excluded: [] })),
        safePublicRead("participation:results", () => getAllDrawResults(), {}),
        Promise.resolve(getGenuaryNow()),
    ]);

    const days: number[] = [];
    for (const entry of snapshot.entries) {
        if (entry.creators.includes(resolved.address)) {
            days.push(entry.day);
        }
    }
    for (const result of Object.values(results)) {
        if (result.entrants?.some((e) => e.address === resolved.address)) {
            days.push(result.day);
        }
    }

    const data = computeParticipation(
        resolved.address,
        days,
        now.getTime(),
        resolved.resolvedFrom,
        getGenuaryWindowStartIso(),
    );

    return NextResponse.json(
        { ok: true, data },
        { headers: { "Cache-Control": "public, max-age=30, s-maxage=30" } },
    );
}
