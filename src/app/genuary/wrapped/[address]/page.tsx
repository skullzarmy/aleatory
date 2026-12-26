import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, Download } from "lucide-react";
import { Avatar } from "@/components/account/Avatar";
import { ByViewer } from "@/components/genuary/ByViewer";
import { CupAddressDisplay } from "@/components/genuary/CupAddressDisplay";
import { OwnPageLink } from "@/components/genuary/OwnPageLink";
import { WrappedPoster } from "@/components/genuary/WrappedPoster";
import { LastGood } from "@/components/LastGood";
import { ReadFailed } from "@/components/ReadFailed";
import { ShareButtons } from "@/components/ShareButtons";
import { BRAND, siteUrl } from "@/lib/config";
import { isWrappedOpen } from "@/lib/genuary-cup-visibility";
import { readWrapped } from "@/lib/genuary-wrapped-read";
import { resolveName } from "@/lib/identity";
import { isAddress } from "@/lib/tzkt";
import { shortAddress } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Params = Promise<{ address: string }>;

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { address } = await params;
    if (!isAddress(address)) return { title: "Wrapped not found" };
    const label = (await resolveName(address).catch(() => null)) ?? shortAddress(address);
    const title = `${label}'s Genuary Wrapped`;
    const description = `See ${label}'s whole Genuary 2027 on ${BRAND.name} in one picture.`;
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
    const { name, label, headline, facts, month, degraded } = story;

    return (
        <LastGood>
            <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:space-y-10 sm:py-12">
                <header className="space-y-3">
                    <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                        Genuary 2027 · Wrapped
                    </p>
                    <h1 className="break-words text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
                        {label}&apos;s Genuary Wrapped
                    </h1>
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
                </header>

                {degraded && (
                    <p role="status" className="text-sm text-muted-foreground">
                        Tezos is running slow. These numbers may still change.
                    </p>
                )}

                {headline ? (
                    <>
                        <WrappedPoster story={story} />
                        <section aria-labelledby="wrapped-facts-heading">
                            <h2 id="wrapped-facts-heading" className="sr-only">
                                The month in numbers
                            </h2>
                            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                {facts.map((fact) => (
                                    <li
                                        key={fact.key}
                                        className="flex min-w-0 items-center gap-4 rounded-2xl border border-border bg-card-background p-5"
                                    >
                                        {fact.key === "favorite" && month.favorite && (
                                            <Avatar
                                                address={month.favorite.artist}
                                                size={48}
                                                fallback={fact.value}
                                            />
                                        )}
                                        <div className="min-w-0">
                                            <h3 className="text-sm font-semibold text-genuary">
                                                {fact.label}
                                            </h3>
                                            <p className="mt-1 break-words text-2xl font-bold tracking-tight text-foreground">
                                                {fact.key === "favorite" && month.favorite ? (
                                                    <Link
                                                        href={`/wallet/${month.favorite.artist}`}
                                                        className={`rounded underline decoration-genuary/60 underline-offset-4 hover:text-genuary ${FOCUS}`}
                                                    >
                                                        {fact.value}
                                                    </Link>
                                                ) : (
                                                    fact.value
                                                )}
                                            </p>
                                            <p className="mt-1 text-sm text-muted-foreground">
                                                {fact.ownDetail ? (
                                                    <ByViewer
                                                        wallet={address}
                                                        own={fact.ownDetail}
                                                        others={fact.detail}
                                                    />
                                                ) : (
                                                    fact.detail
                                                )}
                                            </p>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </section>
                        <section
                            aria-labelledby="wrapped-share-heading"
                            className="max-w-xl space-y-3"
                        >
                            <h2
                                id="wrapped-share-heading"
                                className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                            >
                                Show it off
                            </h2>
                            <ShareButtons
                                url={`${siteUrl()}/genuary/wrapped/${address}`}
                                text={`${label}'s Genuary Wrapped: ${headline.figure} ${headline.line}`}
                                hashtags={["#genuary", "#genuary2027"]}
                            />
                            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                                <a
                                    href={`/genuary/wrapped/${address}/opengraph-image`}
                                    download="genuary-2027-wrapped.png"
                                    className={`inline-flex min-h-[44px] items-center gap-2 rounded text-sm font-semibold text-genuary underline underline-offset-4 hover:opacity-80 ${FOCUS}`}
                                >
                                    <Download className="h-4 w-4" aria-hidden />
                                    Save image
                                </a>
                                <Link
                                    href={`/genuary/stamps/${address}`}
                                    className={`inline-flex min-h-[44px] items-center gap-2 rounded text-sm font-semibold text-genuary underline underline-offset-4 hover:opacity-80 ${FOCUS}`}
                                >
                                    <ByViewer
                                        wallet={address}
                                        own="See my stamp card"
                                        others="See the stamp card"
                                    />
                                    <ArrowRight className="h-4 w-4" aria-hidden />
                                </Link>
                            </div>
                        </section>
                    </>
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
