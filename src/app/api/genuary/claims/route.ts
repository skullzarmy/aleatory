import { NextResponse } from "next/server";
import { cardName, NAME_RULE } from "@/lib/genuary-card-art";
import { claimState, isSignedBy, pressClaim } from "@/lib/genuary-claim-desk";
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
 * Claims a wallet's stamp card with a name on it. The wallet signs for the name,
 * because the card carries it for good. The stamps need no signature: they are
 * worked out from the chain, and the card can only go to the wallet that earned it.
 */
export async function POST(request: Request) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const text = (key: string) => (typeof body?.[key] === "string" ? body[key] : "");
    const wallet = text("wallet").trim();
    if (!isTezosWalletAddress(wallet)) return refuse("Pass a Tezos wallet as `wallet`.", 400);
    const name = text("name");
    if (cardName(name) !== name) return refuse(NAME_RULE, 400);
    try {
        // Netlify sets this one itself, so a caller cannot pick its own.
        const caller = request.headers.get("x-nf-client-connection-ip");
        const turn = `${getGenuaryStorePrefix()}claims:press:${caller}`;
        if (caller && !(await claimTurn(turn, PRESS_GAP))) {
            return refuse("Give it a second, then try again.", 429);
        }
        const signed = {
            name,
            signedAt: text("signedAt"),
            publicKey: text("publicKey"),
            signature: text("signature"),
        };
        if (!isSignedBy(wallet, signed)) {
            return refuse("That signature didn't work. Press Claim my card to sign again.", 401);
        }
        return NextResponse.json(await pressClaim(wallet, name), { headers: NO_STORE });
    } catch (err) {
        console.error("[genuary-claims] %s could not be claimed:", wallet, err);
        return refuse("Claims are down right now. Try again in a few minutes.", 503);
    }
}
