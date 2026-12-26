import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { checkCard, isNews, readStampCard, stampMint } from "@/lib/genuary-stamp-card";
import { stampCardTag, stampProgress } from "@/lib/genuary-stamp-progress";
import { claimTurn, getGenuaryStorePrefix } from "@/lib/genuary-store";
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

/** Seconds between two checks from one address. */
const CHECK_GAP = 3;

const drawAgain = (tag: string) => revalidateTag(tag, { expire: 0 });

/**
 * Reads `wallet`'s newest stamps off the chain, for its owner who has just made
 * or collected something, and clears the pages the CDN drew without them.
 */
async function check(request: Request, wallet: string, headers: HeadersInit) {
    // Netlify sets this one itself, so a caller cannot pick its own.
    const caller = request.headers.get("x-nf-client-connection-ip");
    const turn = `${getGenuaryStorePrefix()}stamps:check:${caller}`;
    if (caller && !(await claimTurn(turn, CHECK_GAP))) {
        return NextResponse.json({ error: "One check at a time." }, { status: 429, headers });
    }
    const news = await checkCard(wallet);
    for (const { generator, day } of news.published) {
        if (day !== null && (await isNews(generator))) drawAgain("genuary");
    }
    for (const generator of news.collected) {
        if (await isNews(`${wallet}:${generator}`)) drawAgain(stampCardTag(wallet));
    }
    return NextResponse.json(news, { headers });
}

/**
 * Stamps the card of whoever minted `token` of `generator`, moments after it
 * landed. Answers `{ minted: null }` while the chain's indexer has yet to see it.
 *
 * With only a `wallet`, checks that card against the chain and answers with it.
 */
export async function POST(request: Request) {
    const headers = { "Cache-Control": "no-store" };
    const body = (await request.json().catch(() => null)) as {
        generator?: unknown;
        token?: unknown;
        wallet?: unknown;
    } | null;
    const { generator, token, wallet } = body ?? {};
    const checking = generator === undefined && token === undefined;
    if (checking && typeof wallet === "string" && isAddress(wallet)) {
        return check(request, wallet, headers).catch(() =>
            NextResponse.json(
                { error: "The card is out of reach right now." },
                { status: 503, headers },
            ),
        );
    }
    if (
        typeof generator !== "string" ||
        !isAddress(generator) ||
        typeof token !== "string" ||
        !/^\d+$/.test(token)
    ) {
        return NextResponse.json(
            { error: "Pass a `generator` and a `token`, or a `wallet`." },
            { status: 400, headers },
        );
    }
    try {
        const minted = await stampMint(generator, token);
        if (minted?.earned && (await isNews(`${minted.wallet}:${generator}`))) {
            drawAgain(stampCardTag(minted.wallet));
        }
        return NextResponse.json({ minted }, { headers });
    } catch {
        return NextResponse.json(
            { error: "The card is out of reach right now." },
            { status: 503, headers },
        );
    }
}
