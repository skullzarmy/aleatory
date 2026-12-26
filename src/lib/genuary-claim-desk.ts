/** What the site answers when somebody claims their card, and while they wait. */
import { getPkhfromPk, verifySignature } from "@taquito/utils";
import { finishAfterResponse } from "./after-response";
import { getGenuaryClockState } from "./genuary";
import { cardName, readCardRecord } from "./genuary-card-art";
import { writeCardRecord } from "./genuary-card-record";
import {
    CARD_PROVIDER,
    getClaim,
    queueClaim,
    STAMP_CARD_CONTRACT,
    type Claim,
} from "./genuary-claims";
import { claimMessage, SIGNED_FOR_MS, type SignedName } from "./genuary-claim-message";
import type { ClaimState } from "./genuary-claim-state";
import { readFinalCard } from "./genuary-stamp-card";
import { earnedStamps, STAMPS_TO_CLAIM } from "./genuary-stamps";
import { getGenuaryNow, getGenuaryWindowStartIso } from "./genuary-store";
import { tapProvider } from "./provider-tap";
import { messageBytes } from "./signed-message";

/** The event is over and there is a contract to claim from. */
export function claimsAreOpen(): boolean {
    if (!STAMP_CARD_CONTRACT) return false;
    const clock = getGenuaryClockState(getGenuaryNow().getTime(), getGenuaryWindowStartIso());
    return clock.phase === "after";
}

export function stateOf(claim: Claim): ClaimState {
    const { status, stamps, opHash, tokenId } = claim;
    if (status === "minted" && tokenId !== undefined) {
        return { state: "minted", stamps, tokenId, opHash };
    }
    return { state: status === "sent" ? "minting" : "queued", stamps, opHash };
}

/** Where a wallet's claim stands. "none" covers a wallet that never pressed. */
export async function claimState(wallet: string): Promise<ClaimState> {
    if (!claimsAreOpen()) return { state: "closed" };
    const claim = await getClaim(wallet);
    return claim ? stateOf(claim) : { state: "none" };
}

/** Whether a wallet itself asked for its card with this name on it, in the last day. */
export function isSignedBy(wallet: string, signed: SignedName, now: Date = new Date()): boolean {
    const { name, signedAt, publicKey, signature } = signed;
    if (cardName(name) !== name) return false;
    const at = new Date(signedAt);
    if (!(Math.abs(now.getTime() - at.getTime()) < SIGNED_FOR_MS)) return false;
    if (at.toISOString() !== signedAt) return false;
    try {
        if (getPkhfromPk(publicKey) !== wallet) return false;
        const message = claimMessage({ wallet, name, contract: STAMP_CARD_CONTRACT, signedAt });
        return verifySignature(messageBytes(message), publicKey, signature);
    } catch {
        // Not a key, or not a signature.
        return false;
    }
}

/**
 * Claims a wallet's card, with a name its owner signed for. The card is worked
 * out here from the chain and minted to the wallet that earned it, and the first
 * claim stands, so the same request sent again answers how that one is doing.
 */
export async function pressClaim(wallet: string, name: string): Promise<ClaimState> {
    if (!claimsAreOpen()) return { state: "closed" };
    const made = await getClaim(wallet);
    // Put in line again, which does nothing unless the first write stopped half way.
    if (made) return stateOf(made.status === "minted" ? made : await enter(wallet, made.stamps));

    const read = await readFinalCard(wallet);
    if (read.state !== "final") return { state: read.state };
    if (earnedStamps(read.card).length < STAMPS_TO_CLAIM) return { state: "short" };

    const record = writeCardRecord(read.card, name);
    // What is about to be written down for good, read back the way it will be drawn.
    const written = readCardRecord(record);
    if (written.wallet !== wallet || written.name !== name) {
        throw new Error(`${wallet}: wrong card`);
    }

    return stateOf(await enter(wallet, record));
}

async function enter(wallet: string, record: string): Promise<Claim> {
    const claim = await queueClaim(wallet, record);
    if (CARD_PROVIDER) finishAfterResponse(tapProvider(CARD_PROVIDER));
    return claim;
}
