import { NextResponse } from "next/server";
import { resolveTezosInput } from "@/lib/genuary-streaks";

export const dynamic = "force-dynamic";

/** Whose card or Wrapped a lookup is after: an address, a `.tez` name or a `hack.tez` one. */
export async function GET(request: Request) {
    const resolved = await resolveTezosInput(new URL(request.url).searchParams.get("q") ?? "");
    if (!resolved.ok) {
        return NextResponse.json(
            { ok: false, reason: resolved.reason },
            { status: resolved.reason === "invalid" ? 400 : 404 },
        );
    }
    return NextResponse.json(
        { ok: true, data: { address: resolved.address } },
        {
            headers: {
                "Cache-Control": "public, max-age=30, s-maxage=30",
                // The CDN keys on the path alone unless told that the query names the wallet.
                "Netlify-Vary": "query",
            },
        },
    );
}
