/** What the site answers when somebody presses claim, and while they wait. */
import { finishAfterResponse } from "./after-response";
import { getGenuaryClockState } from "./genuary";
import { readCardRecord } from "./genuary-card-art";
import { writeCardRecord } from "./genuary-card-record";
import {
    CARD_PROVIDER,
    getClaim,
    queueClaim,
    STAMP_CARD_CONTRACT,
    type Claim,
} from "./genuary-claims";
import type { ClaimState } from "./genuary-claim-state";
import { readFinalCard } from "./genuary-stamp-card";
import { earnedStamps, STAMPS_TO_CLAIM } from "./genuary-stamps";
import { getGenuaryNow, getGenuaryWindowStartIso } from "./genuary-store";
import { tapProvider } from "./provider-tap";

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

/**
 * Claims a wallet's card. Safe to call by anybody and any number of times: the
 * card is worked out here from the chain, it is minted to the wallet that
 * earned it, and the first claim stands.
 */
export async function pressClaim(wallet: string): Promise<ClaimState> {
    if (!claimsAreOpen()) return { state: "closed" };
    const made = await getClaim(wallet);
    // Put in line again, which does nothing unless the first write stopped half way.
    if (made) return stateOf(made.status === "minted" ? made : await enter(wallet, made.stamps));

    const read = await readFinalCard(wallet);
    if (read.state !== "final") return { state: read.state };
    if (earnedStamps(read.card).length < STAMPS_TO_CLAIM) return { state: "short" };

    const record = writeCardRecord(read.card);
    // What is about to be written down for good, read back the way it will be drawn.
    if (readCardRecord(record).wallet !== wallet) throw new Error(`${wallet}: wrong card`);

    return stateOf(await enter(wallet, record));
}

async function enter(wallet: string, record: string): Promise<Claim> {
    const claim = await queueClaim(wallet, record);
    if (CARD_PROVIDER) finishAfterResponse(tapProvider(CARD_PROVIDER));
    return claim;
}
