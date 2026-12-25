import { NextResponse } from "next/server";
import { readStampCard } from "@/lib/genuary-stamp-card";
import { stampProgress } from "@/lib/genuary-stamp-progress";
import { isAddress } from "@/lib/tzkt";

export const dynamic = "force-dynamic";

/** The days a wallet's stamp card holds, for the marks other pages carry. */
export async function GET(request: Request) {
    const wallet = new URL(request.url).searchParams.get("wallet") ?? "";
    if (!isAddress(wallet)) {
        return NextResponse.json({ error: "Pass a Tezos address as `wallet`." }, { status: 400 });
    }
    try {
        const { card, degraded } = await readStampCard(wallet);
        return NextResponse.json(
            { ...stampProgress(card), degraded },
            {
                headers: {
                    "Cache-Control": "public, max-age=30, s-maxage=30",
                    // The CDN keys on the path alone unless told that the query names the wallet.
                    "Netlify-Vary": "query",
                },
            },
        );
    } catch {
        return NextResponse.json({ error: "The card is out of reach right now." }, { status: 503 });
    }
}
