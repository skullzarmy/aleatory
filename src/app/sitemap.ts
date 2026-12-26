import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import { BRAND } from "@/lib/config";
import { GENUARY } from "@/lib/genuary";
import { isWrappedOpen } from "@/lib/genuary-cup-visibility";
import { allFactories } from "@/lib/router";
import {
    fetchGenerators,
    fetchRecentTokens,
    fetchPausedStates,
    fetchSealedStates,
} from "@/lib/tzkt";
import { isBlockedGenerator } from "@/lib/blocklist";

/**
 * Rebuilt hourly, on request. `revalidate` is stale-while-revalidate: the first
 * request after the hour is served the old file and triggers a rebuild, so
 * nobody waits for a chain crawl. `force-dynamic` would walk the chain on every
 * request.
 */
export const revalidate = 3600;
export const dynamic = "force-static";

/**
 * The indexer reads are uncached, because every page that shows chain state
 * wants the truth now. This is the one caller that does not: a crawler is
 * served a file, and the hour above is the promise being kept. Without this the
 * uncached reads inside drag the whole route down to a minute, and every crawl
 * walks the chain again.
 */
const crawl = unstable_cache(
    async () => {
        const deployed = await allFactories()
            .then((f) => Promise.all(f.map((x) => fetchGenerators(x).catch(() => []))))
            .then((lists) => {
                const seen = new Set<string>();
                return lists
                    .flat()
                    .filter((c) => !seen.has(c.address) && (seen.add(c.address), true))
                    .filter((c) => !isBlockedGenerator(c.address));
            })
            .catch(() => []);

        const addresses = deployed.map((c) => c.address);
        const [paused, sealed] = await Promise.all([
            fetchPausedStates(addresses).catch(() => new Map<string, boolean>()),
            fetchSealedStates(addresses).catch(() => new Map<string, boolean>()),
        ]);
        const generators = deployed.filter(
            (c) => !(paused.get(c.address) ?? false) && (sealed.get(c.address) ?? true),
        );

        const tokens = await fetchRecentTokens(
            generators.map((c) => c.address),
            MAX_PIECES,
        ).catch(() => []);

        return { generators, tokens };
    },
    ["sitemap"],
    { revalidate: 3600 },
);

/**
 * The cap on pieces. Past it they are still reachable from their generator,
 * which is where a crawler finds them.
 */
const MAX_PIECES = 5_000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const now = new Date();
    const base = BRAND.url.replace(/\/+$/, "");

    const bridgeSteps = Array.from(
        { length: 8 },
        (_, i) => [`${base}/bridge/${i + 1}`, "weekly" as const, 0.75] as const,
    );

    const stat: MetadataRoute.Sitemap = (
        [
            [base, "hourly", 1],
            [`${base}/explore`, "hourly", 0.95],
            [`${base}/bridge`, "weekly", 0.9],
            ...bridgeSteps,
            [`${base}/bridge/glossary`, "monthly", 0.6],
            [`${base}${GENUARY.route}`, "daily", 0.9],
            [`${base}${GENUARY.route}/theater`, "daily", 0.7],
            [`${base}${GENUARY.route}/stamps`, "weekly", 0.6],
            ...(isWrappedOpen()
                ? [[`${base}${GENUARY.route}/wrapped`, "weekly" as const, 0.6] as const]
                : []),
            [`${base}/docs`, "monthly", 0.7],
            [`${base}/docs/interface`, "monthly", 0.6],
            [`${base}/docs/libraries`, "monthly", 0.6],
            [`${base}/docs/onchain`, "monthly", 0.6],
            [`${base}/docs/params`, "monthly", 0.6],
            [`${base}/docs/provider`, "monthly", 0.6],
            [`${base}/docs/genuary-tags`, "weekly", 0.7],
            [`${base}/docs/genuary-draw`, "weekly", 0.7],
            [`${base}/mints`, "hourly", 0.9],
            [`${base}/market`, "hourly", 0.8],
            [`${base}/providers`, "weekly", 0.5],
            [`${base}/contracts`, "weekly", 0.5],
            [`${base}/about`, "monthly", 0.7],
            [`${base}/templates`, "monthly", 0.7],
            [`${base}/tezos`, "monthly", 0.6],
            [`${base}/terms`, "yearly", 0.3],
            [`${base}/terms/privacy`, "yearly", 0.3],
        ] as const
    ).map(([url, changeFrequency, priority]) => ({
        url,
        changeFrequency,
        priority,
        lastModified: now,
    }));

    // A partial sitemap is worth more than a 500, so every read inside degrades
    // to empty.
    //
    // Straight from TzKT, not through the feed or `fetchAllGenerators`: both
    // resolve an IPFS document per piece, which for five thousand of them is
    // thousands of gateway fetches to produce a list of URLs and dates.
    const { generators, tokens } = await crawl();

    return [
        ...stat,
        ...generators.map((c) => ({
            url: `${base}/generator/${c.address}`,
            lastModified: c.firstActivityTime ? new Date(c.firstActivityTime) : now,
            changeFrequency: "daily" as const,
            priority: 0.8,
        })),
        ...tokens.map((t) => ({
            url: `${base}/piece/${t.contract.address}/${t.tokenId}`,
            lastModified: t.firstTime ? new Date(t.firstTime) : now,
            changeFrequency: "weekly" as const,
            priority: 0.7,
        })),
    ];
}
