/**
 * Where the contracts are, and how to read them. The bot's own copy: nothing
 * here imports from `src/`, because this runs on a machine with no site on it,
 * and `lib/router.ts` wraps Next's caching around every fetch.
 *
 * One address is configured, the router, and everything else is read from it.
 */

import RateKeeper from "rate-keeper";

export type Network = "shadownet" | "mainnet";

const TZKT: Record<Network, string> = {
    shadownet: "https://api.shadownet.tzkt.io",
    mainnet: "https://api.tzkt.io",
};

/**
 * Read when called, never at import. Imports are hoisted above the
 * `dotenv.config()` that fills the environment, so a module constant here reads
 * an empty `.env` and the process starts up reporting itself unconfigured.
 */
export const network = (): Network =>
    (process.env.ALEA_NETWORK as Network) ||
    (process.env.NEXT_PUBLIC_TEZOS_NETWORK as Network) ||
    "shadownet";

export const tzktApi = () => process.env.TZKT_API || TZKT[network()];

export const router = () =>
    process.env.ALEA_ROUTER_ADDRESS || process.env.NEXT_PUBLIC_ROUTER_ADDRESS || "";

/** Ours. The router names the registry, and the registry lists every provider. */
export const provider = () => process.env.ALEA_PROVIDER_ADDRESS || "";

const TZKT_INTERVAL_MS = 250;
const TZKT_QUEUE_ID = 201;
const TZKT_ATTEMPTS = 5;
const TZKT_TIMEOUT_MS = 15_000;
const TZKT_RETRY_CAP_MS = 15_000;
const TRANSIENT = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * Shared queue pacing every TzKT read in this process at 4 req/s. The abort
 * timer starts at dispatch so queued calls do not expire while waiting.
 */
const pacedTzktFetch = RateKeeper(
    (url: string) => globalThis.fetch(url, { signal: AbortSignal.timeout(TZKT_TIMEOUT_MS) }),
    TZKT_INTERVAL_MS,
    { id: TZKT_QUEUE_ID },
);

function retryAfterMs(header: string | null): number | null {
    if (!header) return null;
    const sec = Number(header);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, TZKT_RETRY_CAP_MS);
    const at = Date.parse(header);
    if (Number.isFinite(at)) {
        const delta = at - Date.now();
        if (delta > 0) return Math.min(delta, TZKT_RETRY_CAP_MS);
    }
    return null;
}

export async function tzkt<T>(path: string): Promise<T> {
    const url = `${tzktApi()}${path}`;
    const label = path.split("?")[0];
    let last: unknown;
    let waitMs: number | null = null;

    for (let attempt = 1; attempt <= TZKT_ATTEMPTS; attempt++) {
        if (attempt > 1) {
            const base = 500 * 2 ** (attempt - 2);
            const delay = waitMs ?? base + Math.random() * base;
            waitMs = null;
            await new Promise((r) => setTimeout(r, delay));
        }

        let res: Response;
        try {
            res = await pacedTzktFetch(url);
        } catch (e) {
            last = e;
            continue;
        }

        if (res.status === 204) return null as T;
        if (res.ok) return (await res.json()) as T;
        if (TRANSIENT.has(res.status)) {
            if (res.status === 429) waitMs = retryAfterMs(res.headers.get("retry-after"));
            last = new Error(`${label} answered ${res.status}`);
            continue;
        }
        throw new Error(`${label} answered ${res.status}`);
    }

    throw last instanceof Error ? last : new Error(`${label} did not answer`);
}

export interface Addresses {
    /** Newest first. Nothing is ever removed, so a retired one is still here. */
    factories: string[];
    /** Every marketplace the router has ever held, newest first. */
    marketplaces: string[];
    registry: string;
    resolver: string;
}

/**
 * Read the router. `marketplaces` comes from storage history, because the first
 * marketplace is written at origination and emits nothing, so an event scan
 * loses it along with every fee it still holds.
 */
export async function addresses(): Promise<Addresses> {
    const ROUTER = router();
    if (!ROUTER) throw new Error("ALEA_ROUTER_ADDRESS is not set");

    const s = await tzkt<{
        factories?: string[];
        marketplace?: string;
        registry?: string;
        resolver?: string;
    }>(`/v1/contracts/${ROUTER}/storage`);

    const current = s.marketplace ?? "";
    let history: string[] = [];
    try {
        const rows = await tzkt<{ value?: { marketplace?: string } }[]>(
            `/v1/contracts/${ROUTER}/storage/history?limit=200`,
        );
        for (const row of rows) {
            const address = row?.value?.marketplace;
            if (address && !history.includes(address)) history.push(address);
        }
    } catch {
        // The present came from storage, so this costs the retired contracts
        // and their unswept fees, not the whole reading.
        history = [];
    }

    return {
        factories: Array.isArray(s.factories) ? s.factories : [],
        marketplaces: [current, ...history.filter((m) => m !== current)].filter(Boolean),
        registry: s.registry ?? "",
        resolver: s.resolver ?? "",
    };
}
