import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { BRAND } from "@/lib/config";
import { HOME_COPY } from "@/lib/home-copy";
import { exploreRedirectUrl } from "@/lib/home";
import { fetchHomeData } from "@/lib/home-data";
import { HomeJsonLd } from "@/components/JsonLd";
import { GenuaryStrip } from "@/components/home/GenuaryStrip";
import { HomeHero } from "@/components/home/HomeHero";
import { HomeDoors } from "@/components/home/HomeDoors";
import { HomePlaza } from "@/components/home/HomePlaza";
import { HomeHowItWorks } from "@/components/home/HomeHowItWorks";
import { HomeTrustRow } from "@/components/home/HomeTrustRow";

const CANONICAL_HOME = `${BRAND.url.replace(/\/+$/, "")}/`;

export const metadata: Metadata = {
    title: { absolute: HOME_COPY.meta.title },
    description: HOME_COPY.meta.description,
    alternates: { canonical: CANONICAL_HOME },
    openGraph: {
        type: "website",
        url: CANONICAL_HOME,
        title: HOME_COPY.meta.title,
        description: HOME_COPY.meta.description,
        images: [
            {
                url: "/opengraph-image",
                width: 1200,
                height: 630,
                alt: HOME_COPY.meta.ogAlt,
            },
        ],
    },
    twitter: {
        card: "summary_large_image",
        title: HOME_COPY.meta.title,
        description: HOME_COPY.meta.description,
        images: [
            {
                url: "/opengraph-image",
                alt: HOME_COPY.meta.ogAlt,
            },
        ],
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

    const {
        heroArtwork,
        plazaGenerators,
        plazaLdItems,
        recentCovers,
        mintsToday,
        howItWorksSample,
    } = await fetchHomeData();

    return (
        <div>
            {/* Skip link directly to the Collect and Make doors for keyboard navigation. */}
            <a
                href="#doors"
                className="sr-only rounded-md bg-background px-4 py-2 text-sm font-medium text-foreground underline focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
            >
                {HOME_COPY.skipToDoors}
            </a>
            <HomeJsonLd plazaItems={plazaLdItems} />
            <GenuaryStrip />
            <HomeHero artwork={heroArtwork} />
            <HomeDoors recentCovers={recentCovers} />
            <HomePlaza generators={plazaGenerators} mintsToday={mintsToday} />
            <HomeHowItWorks sample={howItWorksSample} />
            <HomeTrustRow />
        </div>
    );
}
