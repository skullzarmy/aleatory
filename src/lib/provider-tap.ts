/**
 * The tap: tell a provider there is work, at the push endpoint its own contract
 * advertises (ALEATORY-001 §5). Every provider polls regardless, so this only
 * shortens a wait.
 *
 * Anyone can originate a contract whose metadata names any URL, so the
 * destination is checked here before anything leaves. Nothing is sent with the
 * request and the response is discarded.
 */
import { fetchProvider } from "./providers";

/** Hosts that only ever mean "somewhere inside the network this runs on". */
const PRIVATE_HOST =
    /^(localhost$|.*\.local$|.*\.internal$|.*\.localhost$|\[|(\d{1,3}\.){3}\d{1,3}$)/i;

/**
 * A URL worth sending a stranger's request to: https, a named host, no address
 * literal. Cloud metadata services and private networks are reached by literal
 * or by a loopback name, so refusing both covers them without resolving DNS.
 */
function reachable(raw: string): URL | null {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    if (url.protocol !== "https:") return null;
    // Credentials in the URL become a Basic header on a request we make on
    // somebody else's say-so, and a push endpoint has no use for them.
    if (url.username || url.password) return null;
    if (PRIVATE_HOST.test(url.hostname)) return null;
    // A host with no dot is a bare name, resolvable only on the local network.
    if (!url.hostname.includes(".")) return null;
    return url;
}

/** True when the provider advertises a usable endpoint and it was tapped. */
export async function tapProvider(provider: string): Promise<boolean> {
    const known = await fetchProvider(provider).catch(() => null);
    const endpoint = reachable(known?.endpoint?.trim() ?? "");
    if (!endpoint) return false;

    try {
        await fetch(endpoint, {
            method: "POST",
            // A redirect is a second destination this never checked, and is
            // how an allowed host hands the request to a forbidden one.
            redirect: "manual",
            signal: AbortSignal.timeout(5_000),
        });
    } catch {
        // The provider's own poll finds the work by the same rule.
    }
    return true;
}
