import type { Metadata } from "next";
import { fetchLiveCatalog, type GeneratorSummary } from "@/lib/generator";
import { EmptyFeed } from "@/components/feed/EmptyFeed";
import { LiveRefresh } from "@/components/LiveRefresh";
import { LastGood } from "@/components/LastGood";
import { ReadFailed } from "@/components/ReadFailed";
import { GeneratorFeed } from "@/components/generator/GeneratorFeed";
import { BRAND } from "@/lib/config";
import { parseSortKey } from "@/lib/generator-sort";

const EXPLORE_TITLE = "Explore generators";
const EXPLORE_DESCRIPTION =
    "Every generator live on Aleatory, fully on-chain generative art on Tezos. Browse, compare and mint a one-of-a-kind piece.";
const EXPLORE_CANONICAL = `${BRAND.url.replace(/\/+$/, "")}/explore`;

export const metadata: Metadata = {
    title: EXPLORE_TITLE,
    description: EXPLORE_DESCRIPTION,
    alternates: { canonical: EXPLORE_CANONICAL },
    openGraph: {
        type: "website",
        url: EXPLORE_CANONICAL,
        title: `${EXPLORE_TITLE} · ${BRAND.name}`,
        description: EXPLORE_DESCRIPTION,
    },
};

export const dynamic = "force-dynamic";

type Query = { sort?: string; soldOut?: string; covers?: string };

export default async function ExplorePage(props: { searchParams?: Promise<Query> }) {
    let rawSort: string | undefined;
    let hideSoldOut = false;
    let requireCover = true;
    try {
        const query = await props.searchParams;
        rawSort = query?.sort;
        hideSoldOut = query?.soldOut === "hide";
        requireCover = query?.covers !== "all";
    } catch {
        // Query read failed
    }

    const sortKey = parseSortKey(rawSort);

    let catalog: { generators: GeneratorSummary[]; unconfigured: boolean };
    try {
        catalog = await fetchLiveCatalog();
    } catch {
        return <ReadFailed />;
    }
    const generators = catalog.generators;

    if (catalog.unconfigured || generators.length === 0) {
        return (
            <LastGood>
                <div className="mx-auto max-w-7xl px-4 py-8">
                    <LiveRefresh seconds={60} />
                    <EmptyFeed reason={catalog.unconfigured ? "unconfigured" : "no-generators"} />
                </div>
            </LastGood>
        );
    }

    return (
        <LastGood>
            <div className="mx-auto max-w-7xl px-4 py-8">
                <LiveRefresh seconds={60} />
                <GeneratorFeed
                    initial={generators}
                    initialSort={sortKey}
                    initialHideSoldOut={hideSoldOut}
                    initialRequireCover={requireCover}
                />
            </div>
        </LastGood>
    );
}
