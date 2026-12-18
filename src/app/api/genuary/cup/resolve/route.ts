import { NextResponse } from "next/server";
import { getCachedCupStandings } from "@/lib/genuary-cup-chain";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { resolveTezosInput } from "@/lib/genuary-streaks";
import { isAddress } from "@/lib/tzkt";

export const dynamic = "force-dynamic";

/**
 * Resolves a wallet address or `.tez` domain for the "Check a wallet" form on
 * `/genuary/cup`, reporting whether the wallet has counted or excluded Cup activity.
 */
export async function GET(request: Request) {
    if (!isCupVisible()) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { searchParams } = new URL(request.url);
    const raw = (searchParams.get("q") ?? "").trim();
    if (!raw) {
        return NextResponse.json(
            { error: "Enter a Tezos address (tz1…) or .tez domain." },
            { status: 400 },
        );
    }

    let address: string | null = null;
    if (isAddress(raw)) {
        address = raw;
    } else {
        const resolved = await resolveTezosInput(raw);
        address = resolved.ok ? resolved.address : null;
    }

    if (!address) {
        return NextResponse.json(
            { error: "Could not resolve that address or .tez name." },
            { status: 404 },
        );
    }

    const { data } = await getCachedCupStandings();
    const hasStanding = data.standings.some((s) => s.wallet === address);
    const hasExcluded = data.excluded.some((e) => e.wallet === address);
    return NextResponse.json(
        {
            address,
            hasCounted: hasStanding,
            hasActivity: hasStanding || hasExcluded,
        },
        { headers: { "Cache-Control": "no-store" } },
    );
}
