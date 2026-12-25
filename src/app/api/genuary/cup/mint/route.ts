import { NextResponse } from "next/server";
import { previewCupMint, settledCupMint } from "@/lib/genuary-cup-mint";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { isAddress } from "@/lib/tzkt";

export const dynamic = "force-dynamic";

/**
 * What a mint does to a collector's place in the Collector's Cup:
 * `?generator=&wallet=` before it is signed (`wallet` optional), or
 * `?generator=&token=` once it has landed.
 */
export async function GET(request: Request) {
    if (!isCupVisible()) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { searchParams } = new URL(request.url);
    const generator = searchParams.get("generator") ?? "";
    const wallet = searchParams.get("wallet");
    const token = searchParams.get("token");
    if (
        !isAddress(generator) ||
        (wallet !== null && !isAddress(wallet)) ||
        (token !== null && !/^\d+$/.test(token))
    ) {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const effect = await (token === null
        ? previewCupMint(generator, wallet)
        : settledCupMint(generator, token)
    ).catch(() => null);
    return NextResponse.json({ effect }, { headers: { "Cache-Control": "no-store" } });
}
