import { BRAND } from "@/lib/config";
import { HOME_COPY } from "@/lib/home-copy";
import type { PlazaLdItem } from "@/lib/home-data";

/**
 * Structured data (JSON-LD) rendered server-side. `<` is escaped because
 * on-chain metadata values could otherwise close the script tag.
 */
function Ld({ data }: { data: Record<string, unknown> }) {
    return (
        <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
                __html: JSON.stringify(data).replace(/</g, "\\u003c"),
            }}
        />
    );
}

const BASE_URL = BRAND.url.replace(/\/+$/, "");

function absoluteUrl(pathOrUrl: string | undefined): string | undefined {
    if (!pathOrUrl) return undefined;
    if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl;
    return `${BASE_URL}${pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`}`;
}

export function PieceJsonLd({
    name,
    description,
    imageUrl,
    creators,
    mintedAt,
    url,
    generatorName,
}: {
    name: string;
    description?: string;
    imageUrl?: string;
    /** Who made it. schema.org takes a list, which a collaboration needs. */
    creators?: string[];
    mintedAt?: string;
    url: string;
    generatorName?: string;
}) {
    const absImage = absoluteUrl(imageUrl);
    return (
        <Ld
            data={{
                "@context": "https://schema.org",
                "@type": "VisualArtwork",
                name,
                url,
                ...(description ? { description } : {}),
                ...(absImage ? { image: absImage } : {}),
                ...(mintedAt ? { dateCreated: mintedAt } : {}),
                ...(creators?.length
                    ? {
                          creator: creators.map((c) => ({
                              "@type": "Person",
                              name: c,
                              identifier: c,
                              url: `${BASE_URL}/wallet/${c}`,
                          })),
                      }
                    : {}),
                ...(generatorName
                    ? { isPartOf: { "@type": "Collection", name: generatorName } }
                    : {}),
                artform: "Generative art",
                artMedium: "Generative art (on-chain code)",
                isAccessibleForFree: true,
            }}
        />
    );
}

export interface CreatorLd {
    readonly address: string;
    readonly name: string;
}

export function GeneratorJsonLd({
    name,
    description,
    imageUrl,
    creators,
    creatorProfiles,
    dateCreated,
    url,
    size,
}: {
    name: string;
    description?: string;
    imageUrl?: string;
    creators?: string[];
    creatorProfiles?: readonly CreatorLd[];
    dateCreated?: string;
    url: string;
    size?: number;
}) {
    const absImage = absoluteUrl(imageUrl);
    const creatorList = creatorProfiles?.length
        ? creatorProfiles.map((c) => ({
              "@type": "Person",
              name: c.name,
              identifier: c.address,
              url: `${BASE_URL}/wallet/${c.address}`,
          }))
        : creators?.length
          ? creators.map((c) => ({
                "@type": "Person",
                name: c,
                identifier: c,
                url: `${BASE_URL}/wallet/${c}`,
            }))
          : undefined;

    return (
        <Ld
            data={{
                "@context": "https://schema.org",
                "@type": "VisualArtwork",
                name,
                url,
                artform: "Generative art",
                artMedium: "Generative art (on-chain code)",
                ...(description ? { description } : {}),
                ...(absImage ? { image: absImage } : {}),
                ...(dateCreated ? { dateCreated } : {}),
                ...(creatorList ? { creator: creatorList } : {}),
                ...(size ? { artEdition: size } : {}),
            }}
        />
    );
}

export function SiteJsonLd() {
    return (
        <Ld
            data={{
                "@context": "https://schema.org",
                "@type": "WebSite",
                name: BRAND.name,
                url: BASE_URL,
                description: BRAND.description,
            }}
        />
    );
}

/**
 * Home page structured data: Organization, WebSite, and ItemList of the live plaza generators.
 */
export function HomeJsonLd({ plazaItems }: { plazaItems: readonly PlazaLdItem[] }) {
    const graph: Record<string, unknown>[] = [
        {
            "@type": "Organization",
            name: BRAND.name,
            url: BASE_URL,
            logo: `${BASE_URL}/web-app-manifest-512x512.png`,
            sameAs: [BRAND.repo, BRAND.x, BRAND.bluesky, BRAND.discord, BRAND.tezcity],
        },
        {
            "@type": "WebSite",
            name: BRAND.name,
            url: BASE_URL,
            description: HOME_COPY.meta.description,
        },
    ];

    if (plazaItems.length > 0) {
        graph.push({
            "@type": "ItemList",
            name: HOME_COPY.plaza.heading,
            itemListElement: plazaItems.map((item, idx) => {
                const absImage = absoluteUrl(item.coverUrl);
                return {
                    "@type": "ListItem",
                    position: idx + 1,
                    item: {
                        "@type": "VisualArtwork",
                        name: item.name,
                        url: `${BASE_URL}/generator/${item.address}`,
                        artMedium: "Generative art (on-chain code)",
                        ...(absImage ? { image: absImage } : {}),
                        creator: {
                            "@type": "Person",
                            name: item.creatorName,
                            ...(item.creatorAddress
                                ? { url: `${BASE_URL}/wallet/${item.creatorAddress}` }
                                : {}),
                        },
                    },
                };
            }),
        });
    }

    return (
        <Ld
            data={{
                "@context": "https://schema.org",
                "@graph": graph,
            }}
        />
    );
}
