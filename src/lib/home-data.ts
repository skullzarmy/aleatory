/**
 * Cached server-side data loader for the home page (`/`).
 * Uses `cacheWrap` with a 60-second fresh window, and a time budget that serves
 * the last good snapshot while a slow indexer is still answering.
 */
import { after } from "next/server";
import { BRAND, HOME } from "./config";
import { cacheWrap, cachePeek, type CacheOptions } from "./cache";
import {
    fetchLiveCatalog,
    fetchGenerator,
    fetchGeneratorPieces,
    type GeneratorSummary,
} from "./generator";
import { fetchLiveMints } from "./feed";
import { INDEXER_TIMEOUT_MS, fetchMintOperation } from "./tzkt";
import { resolveName } from "./identity";
import { HERO_SHOWCASE, HERO_SHOWCASE_HTML } from "./home-hero-art";
import { shortAddress } from "./utils";
import {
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

/**
 * One indexer read retries for up to about 33 seconds (`indexerFetch`), and
 * Netlify answers 504 once a render passes 30. The live fetch gets this long,
 * the snapshot read the rest of a 4-second total.
 */
const LIVE_BUDGET_MS = 3_500;
const STALE_READ_MS = 500;

const HOME_KEY = "home:data";

const HOME_CACHE: CacheOptions<HomePageData> = {
    freshMs: 60_000,
    l1Ms: 30_000,
    redisTtlSec: 86_400,
    staleOk: (d) => d.plazaGenerators.length > 0,
};

/** Upstream reads of the live home fetch still running in this process, by name. */
const pendingReads = new Map<string, number>();

/**
 * One upstream read of the live home fetch, named for the budget warning and
 * rejected at `deadlineMs`, so a read still retrying falls to its fallback and
 * the live fetch can finish and write the cache.
 */
export function track<T>(
    label: string,
    read: Promise<T>,
    deadlineMs: number = INDEXER_TIMEOUT_MS,
): Promise<T> {
    pendingReads.set(label, (pendingReads.get(label) ?? 0) + 1);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} passed ${deadlineMs}ms`)), deadlineMs);
    });
    return Promise.race([read, deadline]).finally(() => {
        clearTimeout(timer);
        const left = (pendingReads.get(label) ?? 1) - 1;
        if (left > 0) pendingReads.set(label, left);
        else pendingReads.delete(label);
    });
}

/** Names of the reads `track` is still waiting on. */
export function pendingHomeReads(): string[] {
    return [...pendingReads.keys()];
}

/** Keeps the invocation open until the live fetch lands in the cache. */
function finishAfterResponse(work: Promise<unknown>): void {
    try {
        after(() => work.catch(() => {}));
    } catch {
        // Outside a request scope, as in tests. The promise still runs.
    }
}

export function buildShowcaseData(): HomePageData {
    return {
        heroArtwork: {
            address: "",
            title: HERO_SHOWCASE.title,
            artist: HERO_SHOWCASE.artist,
            href: HERO_SHOWCASE.href,
            coverUrl: HERO_SHOWCASE.coverPath,
            code: HERO_SHOWCASE_HTML,
            initialSeed: HERO_SHOWCASE.initialSeed,
        },
        plazaGenerators: [],
        plazaLdItems: [],
        recentCovers: [],
        mintsToday: 0,
        howItWorksSample: {
            codeLines: extractHeroArtLines(HERO_SHOWCASE_HTML, 10),
            seed: HERO_SHOWCASE.initialSeed,
            pieceName: `${HERO_SHOWCASE.title} by ${HERO_SHOWCASE.artist}`,
            pieceHref: HERO_SHOWCASE.href,
            pieceCoverUrl: HERO_SHOWCASE.coverPath,
        },
    };
}

async function fetchHomeDataLive(): Promise<HomePageData> {
    const nowMs = Date.now();
    const [catalog, mintsCatalog] = await Promise.all([
        track("catalog", fetchLiveCatalog()),
        track("live mints", fetchLiveMints()).catch(() => ({
            pieces: [],
            generators: [],
            artists: [],
        })),
    ]);

    const generators = catalog.generators;
    const recentPieces = mintsCatalog.pieces;

    const heroSummary = pickHeroGenerator(generators, HOME.heroGenerator);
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

    const showcase = buildShowcaseData();
    let heroArtwork: HeroArtwork = showcase.heroArtwork;
    let howItWorksSample: HowItWorksSample = showcase.howItWorksSample;

    if (heroSummary) {
        const primaryArtistAddress = heroSummary.artists?.[0] ?? "";
        const [fullHero, artistName, heroPieces] = await Promise.all([
            track("hero generator", fetchGenerator(heroSummary.address)).catch(() => null),
            primaryArtistAddress
                ? track("hero artist name", resolveName(primaryArtistAddress)).catch(() => null)
                : Promise.resolve(null),
            track("hero pieces", fetchGeneratorPieces(heroSummary.address, 6)).catch(() => []),
        ]);

        const renderedPiece =
            heroPieces.find((p) => !p.pending && Boolean(p.imageUrl)) ?? heroPieces[0] ?? null;
        const mintOp = renderedPiece
            ? await track(
                  "hero mint operation",
                  fetchMintOperation(heroSummary.address, renderedPiece.tokenId),
              ).catch(() => null)
            : null;

        const title = fullHero?.name || heroSummary.name || shortAddress(heroSummary.address);
        const artist =
            artistName ||
            heroSummary.artistResolvedName ||
            (primaryArtistAddress ? shortAddress(primaryArtistAddress) : BRAND.name);
        const heroCode = fullHero?.code || "";
        const seed = mintOp?.hash || showcase.heroArtwork.initialSeed;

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
            codeLines: extractHeroArtLines(heroCode || showcase.heroArtwork.code, 10),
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
            const name = await track("creator names", resolveName(addr)).catch(() => null);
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
 * The home page snapshot within `budgetMs`. A live fetch still running at the
 * deadline keeps going and writes the cache when it lands; this request gets
 * the last stored snapshot, or the showcase when there is none.
 */
export async function loadHomeData(
    live: () => Promise<HomePageData>,
    opts: {
        budgetMs?: number;
        staleReadMs?: number;
        cache?: Omit<CacheOptions<HomePageData>, "staleOk">;
    } = {},
): Promise<HomePageData> {
    const budgetMs = opts.budgetMs ?? LIVE_BUDGET_MS;
    const cacheOpts = { ...HOME_CACHE, ...opts.cache };
    const fresh = cacheWrap<HomePageData>(HOME_KEY, live, cacheOpts);

    type Outcome = { data: HomePageData } | "timed out" | "failed";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const first = await Promise.race<Outcome>([
        fresh.then(
            (data) => ({ data }),
            () => "failed",
        ),
        new Promise<Outcome>((resolve) => {
            timer = setTimeout(() => resolve("timed out"), budgetMs);
        }),
    ]);
    clearTimeout(timer);
    if (typeof first === "object") return first.data;

    if (first === "timed out") {
        finishAfterResponse(fresh);
        const waiting = pendingHomeReads().join(", ") || "the cache read";
        console.warn(
            `[home] live data passed ${budgetMs}ms, serving the last snapshot. Still waiting on: ${waiting}`,
        );
    }

    const stale = await cachePeek<HomePageData>(HOME_KEY, {
        timeoutMs: opts.staleReadMs ?? STALE_READ_MS,
        staleOk: cacheOpts.staleOk,
    });
    return stale ?? buildShowcaseData();
}

/** The home page snapshot, live when the indexer answers in time. */
export async function fetchHomeData(): Promise<HomePageData> {
    return loadHomeData(fetchHomeDataLive);
}
