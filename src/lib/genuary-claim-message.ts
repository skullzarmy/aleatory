/**
 * What a wallet signs to claim its stamp card. The site shows it, the wallet
 * signs it, and the server builds it again from the claim it was sent, so a
 * signature is good for that name on that wallet's card from that contract.
 */

/** What the wallet's owner sends with a claim. */
export interface SignedName {
    readonly name: string;
    /** When it was signed, as an ISO time. */
    readonly signedAt: string;
    readonly publicKey: string;
    readonly signature: string;
}

/**
 * How far from now a signature's time may be. A card that waits for the last
 * draw is claimed with the signature it was asked for with, so it is a day.
 */
export const SIGNED_FOR_MS = 86_400_000;

export function claimMessage(claim: {
    readonly wallet: string;
    readonly name: string;
    readonly contract: string;
    readonly signedAt: string;
}): string {
    const { wallet, name, contract, signedAt } = claim;
    const ask = name
        ? `Put "${name}" on my Genuary 2027 stamp card and send it to ${wallet}.`
        : `Send my Genuary 2027 stamp card to ${wallet}.`;
    // The opening is the one Tezos wallets know a message by.
    return `Tezos Signed Message: aleatory.art ${signedAt} ${ask} Card contract: ${contract}`;
}
