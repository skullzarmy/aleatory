/**
 * Claims of the stamp card as a collectible: the line they wait in, and what
 * became of each.
 *
 * The site writes a claim once, with the card's record in it, and the render
 * provider's machine mints from that line (`provider/claims.mts`). A claim is
 * for the card's own wallet whoever sends it, so asking twice, or for somebody
 * else, changes nothing. The chain is the truth about who has a card: the
 * contract mints one per wallet, and a claim is only marked minted from there.
 */
import mainnet from "../../contract/deployments/mainnet.json";
import shadownet from "../../contract/deployments/shadownet.json";
import { NETWORK, type Network } from "./config";
import {
    addToCounter,
    getGenuaryStorePrefix,
    hdelField,
    hgetAll,
    hgetField,
    hgetFields,
    hsetFields,
    hsetMissing,
} from "./genuary-store";

const DEPLOYED: Record<Network, Readonly<Record<string, string | undefined>>> = {
    mainnet,
    shadownet,
};

/** The card contract, or empty on a network that has none yet, where claiming stays closed. */
export const STAMP_CARD_CONTRACT = DEPLOYED[NETWORK].stampCard ?? "";
/** The provider whose machine mints the cards, for the tap that says one is waiting. */
export const CARD_PROVIDER = DEPLOYED[NETWORK].provider ?? "";

export interface Claim {
    readonly wallet: string;
    /** The card's record in hex, fixed when it was claimed. */
    readonly stamps: string;
    readonly at: string;
    readonly status: "queued" | "sent" | "minted";
    /** The pinned document, kept so that a retry pins nothing twice. */
    readonly uri?: string;
    readonly opHash?: string;
    /** The head when the operation went out. */
    readonly sentLevel?: number;
    readonly tokenId?: string;
}

/** Records belong to a contract, so a new one starts with an empty line. */
const claimsKey = () => `${getGenuaryStorePrefix()}claims:${STAMP_CARD_CONTRACT}`;
const waitingKey = () => `${claimsKey()}:waiting`;

export async function getClaim(wallet: string): Promise<Claim | null> {
    return (await hgetField(claimsKey(), wallet)) as Claim | null;
}

/**
 * Puts a card in line, or finds the claim already made. Both writes keep what
 * is there, so two presses at once leave one claim, and a press after a half
 * finished write completes it.
 */
export async function queueClaim(wallet: string, stamps: string): Promise<Claim> {
    const now = new Date();
    const at = now.toISOString();
    await hsetMissing([
        { key: claimsKey(), field: wallet, value: { wallet, stamps, at, status: "queued" } },
        { key: waitingKey(), field: wallet, value: now.getTime() },
    ]);
    return (await getClaim(wallet)) ?? { wallet, stamps, at, status: "queued" };
}

/**
 * The oldest claims whose card is not final on chain yet, and how many there
 * are in all. `skip` passes over one that keeps failing, so it never holds up
 * the line behind it.
 */
export async function waitingClaims(
    limit: number,
    skip: (wallet: string) => boolean = () => false,
): Promise<{ readonly claims: Claim[]; readonly total: number }> {
    const waiting = Object.entries(await hgetAll(waitingKey())) as [string, number][];
    const first = waiting
        .filter(([wallet]) => !skip(wallet))
        .sort((a, b) => a[1] - b[1])
        .slice(0, limit);
    const claims = await hgetFields(
        claimsKey(),
        first.map(([wallet]) => wallet),
    );
    return { claims: claims.filter((c) => c !== null) as Claim[], total: waiting.length };
}

export async function saveClaim(claim: Claim): Promise<void> {
    await hsetFields(claimsKey(), { [claim.wallet]: claim });
}

/** Takes a claim out of the line, once its card is final. */
export async function settleClaim(claim: Claim): Promise<void> {
    await saveClaim(claim);
    await hdelField(waitingKey(), claim.wallet);
}

/** Adds to what minting has cost today, in UTC days, and answers the total in mutez. */
export async function addToSpending(mutez: number, now: Date = new Date()): Promise<number> {
    const day = now.toISOString().slice(0, 10);
    return addToCounter(`${claimsKey()}:spent:${day}`, mutez, 2 * 86_400);
}
