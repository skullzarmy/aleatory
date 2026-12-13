/**
 * Cached server-side data loader for the home page (`/`).
 * Uses `cacheWrap` with a 60-second fresh window and stale-on-error fallback
 * so indexer hiccups serve the last good snapshot.
 */
import { BRAND, HOME } from "./config";
import { cacheWrap } from "./cache";
import {
    fetchLiveCatalog,
    fetchGenerator,
    fetchGeneratorPieces,
    type GeneratorSummary,
} from "./generator";
import { fetchLiveMints } from "./feed";
import { fetchMintOperation } from "./tzkt";
import { resolveName } from "./identity";
import { getBridgeSketch } from "./bridge-sketches";
import { shortAddress } from "./utils";
import {
    HOME_COPY,
    countMintsLast24h,
    extractHeroArtLines,
    pickHeroGenerator,
    pickPlazaGenerators,
} from "./home";
import type { HeroArtwork } from "@/components/home/HomeHero";
import type { HowItWorksSample } from "@/components/home/HomeHowItWorks";

export interface PlazaLdItem {
    readonly address: string;
    readonly name: string;
    readonly creatorAddress?: string;
    readonly creatorName: string;
    readonly coverUrl?: string;
}

export interface HomePageData {
    readonly heroArtwork: HeroArtwork;
    readonly plazaGenerators: GeneratorSummary[];
    readonly plazaLdItems: PlazaLdItem[];
    readonly recentCovers: string[];
    readonly mintsToday: number;
    readonly howItWorksSample: HowItWorksSample;
}

function buildFallbackData(): HomePageData {
    const fallbackSketch = getBridgeSketch(3);
    return {
        heroArtwork: {
            address: "",
            title: HOME_COPY.hero.fallbackTitle,
            artist: HOME_COPY.hero.fallbackArtist,
            href: "/bridge/3",
            coverUrl: "/bridge/ref/span-3.png",
            code: fallbackSketch.reference,
            initialSeed: fallbackSketch.referenceSeed,
        },
        plazaGenerators: [],
        plazaLdItems: [],
        recentCovers: [],
        mintsToday: 0,
        howItWorksSample: {
            codeLines: extractHeroArtLines(fallbackSketch.reference, 10),
            seed: fallbackSketch.referenceSeed,
            pieceName: HOME_COPY.hero.fallbackTitle,
            pieceHref: "/bridge/3",
            pieceCoverUrl: "/bridge/ref/span-3.png",
        },
    };
}

async function fetchHomeDataLive(): Promise<HomePageData> {
    const nowMs = Date.now();
    const [catalog, mintsCatalog] = await Promise.all([
        fetchLiveCatalog(),
        fetchLiveMints().catch(() => ({ pieces: [], generators: [], artists: [] })),
    ]);

    const generators = catalog.generators;
    const recentPieces = mintsCatalog.pieces;

    const heroSummary = pickHeroGenerator(generators, recentPieces, HOME.heroGenerator, nowMs);
    const plazaGenerators = pickPlazaGenerators(generators, 8);
    const mintsToday = countMintsLast24h(recentPieces, nowMs);

    // Gather up to 20 visually diverse covers for the Collect infinite grid:
    // at most 2 recent pieces per generator first so one mint burst doesn't dominate.
    const coverSet = new Set<string>();
    const perGenerator = new Map<string, number>();
    for (const p of recentPieces) {
        if (p.pending || !p.imageUrl) continue;
        const count = perGenerator.get(p.contract) ?? 0;
        if (count >= 2) continue;
        perGenerator.set(p.contract, count + 1);
        coverSet.add(p.imageUrl);
        if (coverSet.size >= 20) break;
    }
    if (coverSet.size < 20) {
        for (const g of plazaGenerators) {
            if (g.coverOk && g.coverUrl) coverSet.add(g.coverUrl);
            if (coverSet.size >= 20) break;
        }
    }
    if (coverSet.size < 20) {
        for (const g of generators) {
            if (!g.paused && g.sealed && g.coverOk && g.coverUrl) coverSet.add(g.coverUrl);
            if (coverSet.size >= 20) break;
        }
    }
    if (coverSet.size < 20) {
        for (const p of recentPieces) {
            if (!p.pending && p.imageUrl) coverSet.add(p.imageUrl);
            if (coverSet.size >= 20) break;
        }
    }
    const recentCovers = [...coverSet];

    const fallback = buildFallbackData();
    let heroArtwork: HeroArtwork = fallback.heroArtwork;
    let howItWorksSample: HowItWorksSample = fallback.howItWorksSample;

    if (heroSummary) {
        const primaryArtistAddress = heroSummary.artists?.[0] ?? "";
        const [fullHero, artistName, heroPieces] = await Promise.all([
            fetchGenerator(heroSummary.address).catch(() => null),
            primaryArtistAddress
                ? resolveName(primaryArtistAddress).catch(() => null)
                : Promise.resolve(null),
            fetchGeneratorPieces(heroSummary.address, 6).catch(() => []),
        ]);

        const renderedPiece =
            heroPieces.find((p) => !p.pending && Boolean(p.imageUrl)) ?? heroPieces[0] ?? null;
        const mintOp = renderedPiece
            ? await fetchMintOperation(heroSummary.address, renderedPiece.tokenId).catch(() => null)
            : null;

        const title = fullHero?.name || heroSummary.name || shortAddress(heroSummary.address);
        const artist =
            artistName ||
            heroSummary.artistResolvedName ||
            (primaryArtistAddress ? shortAddress(primaryArtistAddress) : BRAND.name);
        const heroCode = fullHero?.code || "";
        const seed = mintOp?.hash || fallback.heroArtwork.initialSeed;

        heroArtwork = {
            address: heroSummary.address,
            title,
            artist,
            href: `/generator/${heroSummary.address}`,
            coverUrl: heroSummary.coverUrl || fullHero?.coverUrl || renderedPiece?.imageUrl,
            code: heroCode,
            initialSeed: seed,
        };

        howItWorksSample = {
            codeLines: extractHeroArtLines(heroCode || fallback.heroArtwork.code, 10),
            seed,
            pieceName: renderedPiece?.name || title,
            pieceHref: renderedPiece
                ? `/piece/${renderedPiece.contract}/${renderedPiece.tokenId}`
                : `/generator/${heroSummary.address}`,
            pieceCoverUrl: renderedPiece?.imageUrl || heroSummary.coverUrl || fullHero?.coverUrl,
        };
    }

    // Resolve primary creator display names for the plaza ItemList JSON-LD.
    const uniqueCreators = [
        ...new Set(
            plazaGenerators.map((g) => g.artists?.[0]).filter((a): a is string => Boolean(a)),
        ),
    ];
    const resolvedCreators = new Map<string, string>();
    await Promise.all(
        uniqueCreators.map(async (addr) => {
            const name = await resolveName(addr).catch(() => null);
            if (name) resolvedCreators.set(addr, name);
        }),
    );

    const plazaLdItems: PlazaLdItem[] = plazaGenerators.map((g) => {
        const creatorAddress = g.artists?.[0];
        const creatorName =
            (creatorAddress ? resolvedCreators.get(creatorAddress) : undefined) ||
            g.artistResolvedName ||
            (creatorAddress ? shortAddress(creatorAddress) : BRAND.name);
        return {
            address: g.address,
            name: g.name || shortAddress(g.address),
            creatorAddress,
            creatorName,
            coverUrl: g.coverUrl,
        };
    });

    return {
        heroArtwork,
        plazaGenerators,
        plazaLdItems,
        recentCovers,
        mintsToday,
        howItWorksSample,
    };
}

/**
 * Returns the home page snapshot from `cacheWrap` (60s fresh, stale-on-error).
 * Falls back cleanly when no indexer is configured or all caches are cold.
 */
export async function fetchHomeData(): Promise<HomePageData> {
    try {
        return await cacheWrap<HomePageData>("home:data", fetchHomeDataLive, {
            freshMs: 60_000,
            l1Ms: 30_000,
            redisTtlSec: 86_400,
            staleOk: (d) => d.plazaGenerators.length > 0,
        });
    } catch {
        return buildFallbackData();
    }
}
