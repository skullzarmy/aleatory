/** Server-only: Taquito's crypto has no place in a page's bundle. */
import { getPkhfromPk, verifySignature } from "@taquito/utils";
import { messageBytes } from "./signed-message";

/** Whether a wallet itself signed a message. */
export function isMessageSignedBy(
    wallet: string,
    message: string,
    proof: { readonly publicKey: string; readonly signature: string },
): boolean {
    try {
        if (getPkhfromPk(proof.publicKey) !== wallet) return false;
        return verifySignature(messageBytes(message), proof.publicKey, proof.signature);
    } catch {
        // Not a key, or not a signature.
        return false;
    }
}
