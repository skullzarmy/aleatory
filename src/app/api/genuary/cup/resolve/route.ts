import { NextResponse } from "next/server";
import { getCachedCupStandings } from "@/lib/genuary-cup-chain";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";
import { isAddress } from "@/lib/tzkt";

export const dynamic = "force-dynamic";

const TEZOS_DOMAINS_API = "https://api.tezos.domains/graphql";

async function resolveTezDomainForward(name: string): Promise<string | null> {
    const clean = name.trim().toLowerCase();
    if (!clean.endsWith(".tez") || clean.length > 120) return null;
    try {
        const res = await fetch(TEZOS_DOMAINS_API, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                query: "query Domain($name: String!) { domain(name: $name) { address } }",
                variables: { name: clean },
            }),
            signal: AbortSignal.timeout(4_000),
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { data?: { domain?: { address?: string | null } } };
        const addr = body.data?.domain?.address ?? null;
        return addr && isAddress(addr) ? addr : null;
    } catch {
        return null;
    }
}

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
    if (isTezosWalletAddress(raw) || isAddress(raw)) {
        address = raw;
    } else if (raw.toLowerCase().endsWith(".tez")) {
        address = await resolveTezDomainForward(raw);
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
