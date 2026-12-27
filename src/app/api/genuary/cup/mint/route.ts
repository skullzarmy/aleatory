import { NextResponse } from "next/server";
import { callerTurn } from "@/lib/caller-turn";
import { previewCupMint, settledCupMint } from "@/lib/genuary-cup-mint";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { isAddress } from "@/lib/tzkt";

export const dynamic = "force-dynamic";

/** Seconds between two looks from one address: at a mint to come, and at one that landed. */
const PREVIEW_GAP = 1;
const SETTLED_GAP = 3;

const NO_STORE = { "Cache-Control": "no-store" };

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
    const mayLook = await (token === null
        ? callerTurn(request, "cup:preview", PREVIEW_GAP)
        : callerTurn(request, "cup:mint", SETTLED_GAP)
    ).catch(() => null);
    if (mayLook === false) {
        return NextResponse.json(
            { error: "One look at a time." },
            { status: 429, headers: NO_STORE },
        );
    }
    // Null when the store is out of reach, and the count with it.
    const effect = !mayLook
        ? null
        : await (token === null
              ? previewCupMint(generator, wallet)
              : settledCupMint(generator, token)
          ).catch(() => null);
    return NextResponse.json({ effect }, { headers: NO_STORE });
}
