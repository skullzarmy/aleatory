import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { fetchPiece } from "@/lib/piece";
import { Suspense } from "react";
import { ArtifactFrame } from "@/components/piece/ArtifactFrame";
import { PieceArriving } from "@/components/piece/PieceArriving";
import { JustMinted } from "@/components/piece/JustMinted";
import { fetchGenerator } from "@/lib/generator";
import { decodeParams, specsOf } from "@/lib/params";
import { PieceFacts } from "@/components/piece/PieceFacts";
import { PieceFeatures } from "@/components/piece/PieceFeatures";
import { PieceMarket } from "@/components/piece/PieceMarket";
import { fetchListingFor, fetchOffersFor } from "@/lib/market";
import { fetchProvenance } from "@/lib/provenance";
import { Provenance } from "@/components/piece/Provenance";
import { ShareButtons } from "@/components/ShareButtons";
import { BRAND, siteUrl } from "@/lib/config";
import { maxDprFor } from "@/lib/renderLimits";
import { resolveName, fetchProfile, socialHandle } from "@/lib/identity";
import { shortAddress } from "@/lib/utils";
import { LiveRefresh } from "@/components/LiveRefresh";
import { LastGood } from "@/components/LastGood";
import { ReadFailed } from "@/components/ReadFailed";
import { PieceJsonLd } from "@/components/JsonLd";
import { isAddress } from "@/lib/tzkt";
import { getGenuaryEntryDays } from "@/lib/genuary-chain";
import { genuaryEntryDay } from "@/lib/genuary";
import { getCupWindowDates, isCupOpen } from "@/lib/genuary-cup-visibility";
import { getGenuaryWindowStartIso } from "@/lib/genuary-store";
import { GenuaryEntryNote } from "@/components/genuary/GenuaryEntryBadge";
import type { Piece } from "@/lib/piece";
import type { Generator } from "@/lib/generator";

/**
 * Rendered per request. `revalidate` here made this a prerendered document, and
 * the refresh below re-fetched that same document rather than the chain.
 */
export const dynamic = "force-dynamic";

type Params = Promise<{ contract: string; tokenId: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { contract, tokenId } = await params;
    const piece = await fetchPiece(contract, tokenId).catch(() => null);
    if (!piece) return { title: "Piece" };

    // The first creator only. A title is one line and a search result shows
    // less of it than that.
    const first = piece.artists[0];
    const artist = first
        ? ((await resolveName(first).catch(() => null)) ?? shortAddress(first))
        : null;
    const others = piece.artists.length - 1;

    // The root template appends " · Aleatory".
    const byline = artist
        ? `${piece.name} by ${artist}${others > 0 ? ` and ${others} ${others === 1 ? "other" : "others"}` : ""}`
        : piece.name;
    const title = `${byline} · ${BRAND.name}`;
    const description =
        piece.description ||
        `A one-of-a-kind piece from ${piece.generatorName || "a generator"} on ${BRAND.name}, fully on-chain generative art on Tezos.`;
    const images = piece.imageUrl ? [{ url: piece.imageUrl }] : undefined;

    return {
        title: byline,
        description,
        alternates: { canonical: `/piece/${contract}/${tokenId}` },
        openGraph: { type: "article", siteName: BRAND.name, title, description, images },
        // Without this X falls back to the small card, cropping a square image to a thumbnail.
        twitter: {
            card: piece.imageUrl ? "summary_large_image" : "summary",
            title,
            description,
            images: piece.imageUrl ? [piece.imageUrl] : undefined,
        },
    };
}

export default async function PiecePage({ params }: { params: Params }) {
    const { contract, tokenId } = await params;
    if (!isAddress(contract) || !/^\d+$/.test(tokenId)) notFound();

    let piece: Piece | null;
    try {
        piece = await fetchPiece(contract, tokenId);
    } catch {
        return <ReadFailed />;
    }

    // The indexer may not have caught up yet; check the contract's next_token_id
    // (the count it has issued) before treating a token as not existing.
    if (!piece?.seed) {
        let generator: Generator | null;
        try {
            generator = await fetchGenerator(contract);
        } catch {
            return <ReadFailed />;
        }
        const minted = generator ? Number(tokenId) < generator.minted : false;
        if (!minted) return notFound();
        return (
            <LastGood>
                <PieceArriving contract={contract} tokenId={tokenId} />
            </LastGood>
        );
    }

    const [listing, offers, generator, artistProfiles, provenance, genuaryDays] = await Promise.all(
        [
            fetchListingFor(contract, tokenId).catch(() => null),
            fetchOffersFor(contract, tokenId).catch(() => []),
            fetchGenerator(contract).catch(() => null),
            Promise.all(piece.artists.map((a) => fetchProfile(a).catch(() => null))),
            fetchProvenance(contract, tokenId).catch(() => []),
            getGenuaryEntryDays().catch(() => new Map<string, number>()),
        ],
    );
    const genuaryDay = genuaryDays.get(contract);
    const mintDay = genuaryEntryDay(piece.mintedAt, getGenuaryWindowStartIso());
    const mintStamp =
        genuaryDay !== undefined && mintDay !== null
            ? {
                  day: genuaryDay,
                  seed: piece.seed,
                  gold: mintDay === genuaryDay,
                  artists: piece.artists,
                  opens: isCupOpen()
                      ? getCupWindowDates(getGenuaryWindowStartIso()).windowEndDay
                      : null,
              }
            : null;
    const royaltyTotal = piece.royalties.reduce((n, r) => n + r.bps, 0);
    // One entry per creator, so a share post tags everyone who made it.
    const artistHandles = piece.artists.map((a, i) => ({
        address: a,
        twitter: socialHandle(artistProfiles[i], "twitter") ?? undefined,
        bluesky: socialHandle(artistProfiles[i], "bluesky") ?? undefined,
        farcaster: socialHandle(artistProfiles[i], "farcaster") ?? undefined,
        telegram: socialHandle(artistProfiles[i], "telegram") ?? undefined,
    }));

    // Null for an open edition, which has nothing to count down.
    const remaining = piece.editionSize > 0 ? Math.max(0, piece.editionSize - piece.minted) : null;

    // The piece already resolved above, so its generator exists on chain — a
    // failed fetch here is a transient read, not a generator that was never
    // declared. Below, a failure reads the same as "declares no params" and
    // the live run gets an empty schema, which can resolve this token's
    // params to the wrong values (clamped/defaulted instead of what it
    // actually minted with). A published image was rendered against the
    // real schema, so when one exists it is the honest thing to show, not a
    // live run guessing at params it cannot actually read right now.
    const cachedImage = piece.pending ? undefined : piece.imageUrl;
    const schemaUnknown = !generator && Boolean(cachedImage);

    const paramsSchema = specsOf(generator?.paramsSchema);
    const resolvedParams = decodeParams(paramsSchema, piece.params);

    const paramIds = new Set(paramsSchema.map((p) => p.id));
    const features = (piece.metadata?.attributes ?? []).filter((a) => !paramIds.has(a.name));

    return (
        <LastGood>
            <div className="mx-auto max-w-6xl px-4 py-8">
                <LiveRefresh seconds={30} />
                <PieceJsonLd
                    name={piece.name}
                    description={piece.description}
                    imageUrl={piece.imageUrl}
                    creators={piece.artists}
                    mintedAt={piece.mintedAt}
                    generatorName={piece.generatorName}
                    url={`${siteUrl()}/piece/${contract}/${tokenId}`}
                />
                {/* Only for whoever arrived here from the mint; a shared link gets the plain page. */}
                <Suspense fallback={null}>
                    <JustMinted
                        contract={contract}
                        tokenId={tokenId}
                        cupOpen={genuaryDay !== undefined && isCupOpen()}
                        stamp={mintStamp}
                        remaining={remaining}
                        shareUrl={`${siteUrl()}/piece/${contract}/${tokenId}`}
                        shareText={`I minted ${piece.name} on ${BRAND.name}`}
                        artistHandles={artistHandles}
                    />
                </Suspense>

                <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
                    <div className="min-w-0">
                        {/* Params must be passed, or the frame renders the generator's fallbacks
                        instead of the piece on the token.

                        No image while it is pending. The pending document
                        carries the generator's cover as its `displayUri`, so
                        `imageUrl` at this point is a picture of a different
                        piece, and showing it under this token's name says it is
                        this one. */}
                        <ArtifactFrame
                            code={schemaUnknown ? undefined : piece.code}
                            seed={schemaUnknown ? undefined : piece.seed}
                            params={resolvedParams}
                            imageUrl={cachedImage}
                            coverUrl={generator?.coverUrl}
                            name={piece.name}
                            maxDpr={maxDprFor(contract)}
                        />
                        <PieceFeatures features={features} />
                    </div>

                    <div className="min-w-0">
                        <h1 className="break-words text-xl font-semibold tracking-tight">
                            {piece.name}
                        </h1>
                        {genuaryDay !== undefined && (
                            <GenuaryEntryNote day={genuaryDay} cupOpen={isCupOpen()} />
                        )}
                        {piece.description && (
                            <p className="mt-2 break-words text-sm text-muted-foreground">
                                {piece.description}
                            </p>
                        )}

                        {piece.pending && (
                            <p className="mt-4 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                                The image is still being made. You own this piece and can trade it
                                now, and you can run it above.
                            </p>
                        )}

                        {generator && !generator.paused && !generator.soldOut && (
                            <Link
                                href={`/generator/${contract}`}
                                className="mt-4 flex items-center justify-between rounded-md border border-alea-600/40 bg-alea-600/10 px-3 py-2 text-sm font-medium hover:bg-alea-600/15"
                            >
                                Generator open · Mint one
                                <ChevronRight size={14} aria-hidden />
                            </Link>
                        )}

                        <div className="mt-4">
                            <PieceMarket
                                contract={contract}
                                tokenId={tokenId}
                                owner={piece.owner}
                                listing={listing}
                                offers={offers}
                                royaltyBps={royaltyTotal}
                            />
                        </div>

                        <div className="mt-4">
                            <PieceFacts
                                piece={piece}
                                listing={listing}
                                paramsSchema={paramsSchema}
                                resolvedParams={resolvedParams}
                            />
                        </div>

                        <div className="mt-4">
                            <ShareButtons
                                url={`${siteUrl()}/piece/${contract}/${tokenId}`}
                                text={`${piece.name}${piece.generatorName ? `, from ${piece.generatorName}` : ""}`}
                                artistHandles={artistHandles}
                            />
                        </div>
                    </div>
                </div>

                <div className="mt-12 max-w-sm">
                    <Provenance events={provenance} />
                </div>
            </div>
        </LastGood>
    );
}
