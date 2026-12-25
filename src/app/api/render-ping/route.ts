import { NextResponse } from "next/server";
import { tapProvider } from "@/lib/provider-tap";

/**
 * Tell the provider a generator names that a piece is waiting.
 *
 * ALEATORY-001 §5: a provider may advertise a push endpoint in its TZIP-016
 * metadata. The address comes from the generator and the URL from that
 * provider's own contract, so somebody else's provider gets notified for
 * somebody else's generator. Every provider polls regardless, so this only
 * shortens a wait.
 *
 * The destination is chosen by a stranger and this route is unauthenticated, so
 * `provider-tap.ts` decides which destinations are worth a request.
 *
 * A route rather than a call from the browser, so those checks run out of reach
 * of whoever is minting.
 */

/**
 * A gap between calls, per running instance, so it slows a hammer without
 * bounding one. What limits the damage is that the request is 1:1 with no body,
 * to a destination published on chain by a contract somebody paid to originate.
 */
let lastAt = 0;
const MIN_GAP_MS = 250;

export async function POST(request: Request): Promise<NextResponse> {
    const now = Date.now();
    if (now - lastAt < MIN_GAP_MS) {
        return NextResponse.json({ pinged: false, why: "too many" }, { status: 429 });
    }
    lastAt = now;

    const { provider } = (await request.json().catch(() => ({}))) as { provider?: string };
    if (!provider || !/^KT1[0-9A-Za-z]{33}$/.test(provider)) {
        return NextResponse.json({ pinged: false, why: "no provider named" });
    }

    if (!(await tapProvider(provider))) {
        return NextResponse.json({ pinged: false, why: "no usable push endpoint" });
    }
    return NextResponse.json({ pinged: true });
}
