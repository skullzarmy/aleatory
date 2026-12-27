import { claimTurn, getGenuaryStorePrefix } from "./genuary-store";

/**
 * Whether whoever sent `request` may do `what` now: once in every `seconds`
 * from one address. A caller with no address, as in development, always may.
 */
export async function callerTurn(
    request: Request,
    what: string,
    seconds: number,
): Promise<boolean> {
    // Netlify sets this one itself, so a caller cannot pick its own.
    const caller = request.headers.get("x-nf-client-connection-ip");
    return !caller || claimTurn(`${getGenuaryStorePrefix()}${what}:${caller}`, seconds);
}
