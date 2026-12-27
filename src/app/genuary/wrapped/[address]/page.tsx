import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Avatar } from "@/components/account/Avatar";
import { ByViewer } from "@/components/genuary/ByViewer";
import { CupAddressDisplay } from "@/components/genuary/CupAddressDisplay";
import { OwnPageLink } from "@/components/genuary/OwnPageLink";
import { PieceLink } from "@/components/genuary/PieceLink";
import { FOCUS } from "@/components/genuary/style";
import { WrappedOpening } from "@/components/genuary/WrappedOpening";
import { WrappedShare } from "@/components/genuary/WrappedShare";
import { LastGood } from "@/components/LastGood";
import { ReadFailed } from "@/components/ReadFailed";
import { siteUrl } from "@/lib/config";
import { isWrappedOpen } from "@/lib/genuary-cup-visibility";
import { readWrapped } from "@/lib/genuary-wrapped-read";
import { resolveName } from "@/lib/identity";
import { isAddress } from "@/lib/tzkt";
import { shortAddress } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Params = Promise<{ address: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { address } = await params;
    if (!isAddress(address)) return { title: "Wrapped not found" };
    const label = (await resolveName(address).catch(() => null)) ?? shortAddress(address);
    const title = `${label}'s Genuary Wrapped`;
    const description = `${label}'s whole Genuary, played back in the art they made and collected.`;
    return {
        title,
        description,
        alternates: { canonical: `/genuary/wrapped/${address}` },
        openGraph: {
            type: "website",
            title,
            description,
            url: `${siteUrl()}/genuary/wrapped/${address}`,
        },
        twitter: { card: "summary_large_image", title, description },
    };
}

export default async function WrappedPage({ params }: { params: Params }) {
    const { address } = await params;
    if (!isAddress(address)) notFound();
    if (!isWrappedOpen()) redirect(`/genuary/stamps/${address}`);
    const story = await readWrapped(address).catch(() => null);
    if (!story) return <ReadFailed />;
    const { name, best, scenes, degraded } = story;

    return (
        <LastGood>
            <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:space-y-10 sm:py-12">
                {best ? (
                    <WrappedOpening story={story} />
                ) : (
                    <h1 className="break-words text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
                        {story.label}&apos;s Genuary Wrapped
                    </h1>
                )}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <CupAddressDisplay
                        address={address}
                        name={name}
                        linkTarget="wallet"
                        withAvatar
                    />
                    <OwnPageLink
                        shown={address}
                        path="/genuary/wrapped"
                        own="See my Wrapped"
                        start="Find my Wrapped"
                    />
                </div>

                {degraded && (
                    <p role="status" className="text-sm text-muted-foreground">
                        Tezos is running slow. These numbers may still change.
                    </p>
                )}

                {best ? (
                    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-12">
                        <section aria-labelledby="wrapped-facts-heading">
                            <h2 id="wrapped-facts-heading" className="sr-only">
                                The month in a list
                            </h2>
                            <ul className="divide-y divide-border">
                                {scenes.map((scene) => (
                                    <li
                                        key={scene.kind}
                                        className="flex items-center gap-4 py-4 first:pt-0"
                                    >
                                        {scene.about && (
                                            <Avatar
                                                address={scene.about.wallet}
                                                size={48}
                                                fallback={scene.about.name}
                                            />
                                        )}
                                        <div className="min-w-0">
                                            <p className="break-words text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                                                <ByViewer wallet={address} {...scene.line} />
                                            </p>
                                            {scene.small.own && (
                                                <p className="mt-1 break-words text-sm text-muted-foreground">
                                                    {scene.kind === "first" ? (
                                                        <PieceLink piece={scene.pieces[0]} />
                                                    ) : (
                                                        <ByViewer
                                                            wallet={address}
                                                            {...scene.small}
                                                        />
                                                    )}
                                                </p>
                                            )}
                                        </div>
                                        {scene.about && (
                                            <Link
                                                href={`/wallet/${scene.about.wallet}`}
                                                aria-label={scene.about.name}
                                                className={`ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-genuary hover:opacity-80 ${FOCUS}`}
                                            >
                                                <ArrowRight className="h-5 w-5" aria-hidden />
                                            </Link>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </section>
                        <section aria-labelledby="wrapped-share-heading" className="space-y-3">
                            <h2
                                id="wrapped-share-heading"
                                className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                            >
                                Show it off
                            </h2>
                            <WrappedShare story={story} />
                        </section>
                    </div>
                ) : (
                    <div className="rounded-2xl border border-dashed border-border bg-card-background p-8 text-center">
                        <p className="text-lg font-semibold text-foreground">No Genuary here yet</p>
                        <p className="mt-2 text-sm text-muted-foreground">
                            There are 31 days of art to explore.{" "}
                            <Link
                                href="/genuary"
                                className={`rounded font-semibold text-foreground underline underline-offset-4 hover:text-genuary ${FOCUS}`}
                            >
                                Start exploring
                            </Link>
                        </p>
                    </div>
                )}
            </div>
        </LastGood>
    );
}
