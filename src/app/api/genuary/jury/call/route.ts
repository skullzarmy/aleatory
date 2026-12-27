import { NextResponse } from "next/server";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";
import { juryCall } from "@/lib/genuary-jury";

export const dynamic = "force-dynamic";

/**
 * What the site asks of a connected wallet: to vote, to watch, or nothing. Jury
 * wallets are public in /genuary/ineligible.json, and this says no more than that.
 */
export async function GET(request: Request) {
    const wallet = new URL(request.url).searchParams.get("wallet")?.trim() ?? "";
    const headers = {
        "Cache-Control": "public, max-age=0, s-maxage=30",
        "Netlify-Vary": "query=wallet",
    };
    if (!isTezosWalletAddress(wallet)) return NextResponse.json({ call: null }, { headers });
    try {
        return NextResponse.json({ call: await juryCall(wallet) }, { headers });
    } catch {
        return NextResponse.json({ call: null }, { headers: { "Cache-Control": "no-store" } });
    }
}
