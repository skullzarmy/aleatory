import { NextResponse } from "next/server";
import { claimState, pressClaim } from "@/lib/genuary-claim-desk";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";
import { claimTurn, getGenuaryStorePrefix } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
/** Seconds between two presses from one address. */
const PRESS_GAP = 3;

const refuse = (error: string, status: number) =>
    NextResponse.json({ error }, { status, headers: NO_STORE });

/** Where a wallet's claim stands. */
export async function GET(request: Request) {
    const wallet = new URL(request.url).searchParams.get("wallet")?.trim() ?? "";
    if (!isTezosWalletAddress(wallet)) return refuse("Pass a Tezos wallet as `wallet`.", 400);
    try {
        return NextResponse.json(await claimState(wallet), {
            headers: {
                // Long enough that a crowd watching one card is one read of the store.
                "Cache-Control": "public, max-age=0, s-maxage=2",
                "Netlify-Vary": "query=wallet",
            },
        });
    } catch {
        return refuse("Claims are down right now. Try again in a few minutes.", 503);
    }
}

/**
 * Claims a wallet's stamp card. There is nothing to sign and nothing here to
 * prove who is asking, because it makes no difference: the card is worked out
 * from the chain and can only go to the wallet that earned it, once.
 */
export async function POST(request: Request) {
    const body = (await request.json().catch(() => null)) as { wallet?: unknown } | null;
    const wallet = typeof body?.wallet === "string" ? body.wallet.trim() : "";
    if (!isTezosWalletAddress(wallet)) return refuse("Pass a Tezos wallet as `wallet`.", 400);
    try {
        // Netlify sets this one itself, so a caller cannot pick its own.
        const caller = request.headers.get("x-nf-client-connection-ip");
        const turn = `${getGenuaryStorePrefix()}claims:press:${caller}`;
        if (caller && !(await claimTurn(turn, PRESS_GAP))) {
            return refuse("Give it a second, then try again.", 429);
        }
        return NextResponse.json(await pressClaim(wallet), { headers: NO_STORE });
    } catch (err) {
        console.error("[genuary-claims] %s could not be claimed:", wallet, err);
        return refuse("Claims are down right now. Try again in a few minutes.", 503);
    }
}
