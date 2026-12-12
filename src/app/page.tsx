import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { BRAND, HOME } from "@/lib/config";
import { fetchLiveCatalog, fetchGenerator, fetchGeneratorPieces } from "@/lib/generator";
import { fetchLiveMints } from "@/lib/feed";
import { fetchMintOperation } from "@/lib/tzkt";
import { resolveName } from "@/lib/identity";
import { getBridgeSketch } from "@/lib/bridge-sketches";
import { shortAddress } from "@/lib/utils";
import {
    HOME_COPY,
    countMintsLast24h,
    exploreRedirectUrl,
    extractHeroArtLines,
    pickHeroGenerator,
    pickPlazaGenerators,
} from "@/lib/home";
import { SiteJsonLd } from "@/components/JsonLd";
import { GenuaryStrip } from "@/components/home/GenuaryStrip";
import { HomeHero, type HeroArtwork } from "@/components/home/HomeHero";
import { HomeDoors } from "@/components/home/HomeDoors";
import { HomePlaza } from "@/components/home/HomePlaza";
import { HomeHowItWorks, type HowItWorksSample } from "@/components/home/HomeHowItWorks";
import { HomeTrustRow } from "@/components/home/HomeTrustRow";

export const metadata: Metadata = {
    title: { absolute: HOME_COPY.meta.title },
    description: HOME_COPY.meta.description,
    alternates: { canonical: "/" },
    openGraph: {
        type: "website",
        url: BRAND.url,
        title: HOME_COPY.meta.title,
        description: HOME_COPY.meta.description,
    },
};

export const dynamic = "force-dynamic";

type Query = { sort?: string; soldOut?: string; covers?: string };

export default async function HomePage(props: { searchParams?: Promise<Query> }) {
    let query: Query | undefined;
    try {
        query = await props.searchParams;
    } catch {
        // Query unavailable
    }

    const redirectTarget = exploreRedirectUrl(query);
    if (redirectTarget) {
        permanentRedirect(redirectTarget);
    }

    const nowMs = Date.now();
    const [catalog, mintsCatalog] = await Promise.all([
        fetchLiveCatalog().catch(() => ({ generators: [], unconfigured: false })),
        fetchLiveMints().catch(() => ({ pieces: [], generators: [], artists: [] })),
    ]);

    const generators = catalog.generators;
    const recentPieces = mintsCatalog.pieces;

    const heroSummary = pickHeroGenerator(generators, recentPieces, HOME.heroGenerator, nowMs);
    const plazaGenerators = pickPlazaGenerators(generators, 8);
    const mintsToday = countMintsLast24h(recentPieces, nowMs);

    // Recent piece covers for the Collect door 2x2 rotating preview.
    const coverSet = new Set<string>();
    for (const p of recentPieces) {
        if (!p.pending && p.imageUrl) {
            coverSet.add(p.imageUrl);
            if (coverSet.size >= 16) break;
        }
    }
    if (coverSet.size < 4) {
        for (const g of plazaGenerators) {
            if (g.coverUrl) coverSet.add(g.coverUrl);
            if (coverSet.size >= 8) break;
        }
    }
    const recentCovers = [...coverSet];

    // Resolve hero generator code, artist name, and one real minted piece for "How it works".
    const fallbackSketch = getBridgeSketch(3);
    let heroArtwork: HeroArtwork = {
        address: "",
        title: HOME_COPY.hero.fallbackTitle,
        artist: HOME_COPY.hero.fallbackArtist,
        href: "/bridge/3",
        coverUrl: "/bridge/ref/span-3.png",
        code: fallbackSketch.reference,
        initialSeed: fallbackSketch.referenceSeed,
    };

    let howItWorksSample: HowItWorksSample = {
        codeLines: extractHeroArtLines(fallbackSketch.reference, 10),
        seed: fallbackSketch.referenceSeed,
        pieceName: HOME_COPY.hero.fallbackTitle,
        pieceHref: "/bridge/3",
        pieceCoverUrl: "/bridge/ref/span-3.png",
    };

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
        const seed = mintOp?.hash || fallbackSketch.referenceSeed;

        heroArtwork = {
            address: heroSummary.address,
            title,
            artist,
            href: `/generator/${heroSummary.address}`,
            coverUrl: heroSummary.coverUrl || fullHero?.coverUrl || renderedPiece?.imageUrl,
            code: heroCode,
            initialSeed: seed,
        };

        const codeLines = extractHeroArtLines(heroCode || fallbackSketch.reference, 10);
        howItWorksSample = {
            codeLines,
            seed,
            pieceName: renderedPiece?.name || title,
            pieceHref: renderedPiece
                ? `/piece/${renderedPiece.contract}/${renderedPiece.tokenId}`
                : `/generator/${heroSummary.address}`,
            pieceCoverUrl: renderedPiece?.imageUrl || heroSummary.coverUrl || fullHero?.coverUrl,
        };
    }

    return (
        <div>
            {/* Skip link directly to the Collect and Make doors for keyboard navigation. */}
            <a
                href="#doors"
                className="sr-only rounded-md bg-background px-4 py-2 text-sm font-medium text-foreground underline focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
            >
                {HOME_COPY.skipToDoors}
            </a>
            <SiteJsonLd />
            <GenuaryStrip />
            <HomeHero artwork={heroArtwork} />
            <HomeDoors recentCovers={recentCovers} />
            <HomePlaza generators={plazaGenerators} mintsToday={mintsToday} />
            <HomeHowItWorks sample={howItWorksSample} />
            <HomeTrustRow />
        </div>
    );
}
