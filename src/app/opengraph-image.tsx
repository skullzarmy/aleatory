import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { hashSeed, renderGenerativeSvg, type ArtPalette } from "@/lib/genuary-art";
import { HOME_COPY } from "@/lib/home";
import { renderLogo } from "@/lib/logo";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = HOME_COPY.meta.ogAlt;
export const revalidate = 3600;

/**
 * Curated Aleatory-owned palettes for the 9 generative tiles on the home OG card.
 * Keeps third-party artist works out of promotional link previews and renders
 * deterministically with zero external network fetches.
 */
const OG_TILE_PALETTES: readonly ArtPalette[] = [
    { bg: "#1c2028", ink: "#f2efe8", muted: "#5c6476", accent: "#fbbf24", brand: "#6084e9" },
    { bg: "#f4efe6", ink: "#191c22", muted: "#8c867a", accent: "#3c67dd", brand: "#b45309" },
    { bg: "#141d22", ink: "#e8f1f0", muted: "#526870", accent: "#2dd4bf", brand: "#6084e9" },
    { bg: "#ece7dc", ink: "#1b2845", muted: "#7e8694", accent: "#0f766e", brand: "#3c67dd" },
    { bg: "#171c2e", ink: "#f1ebe0", muted: "#5f6a84", accent: "#6084e9", brand: "#fbbf24" },
];

const OG_TILE_SEEDS: readonly { seed: string; family: number; palette: number }[] = [
    { seed: "aleatory-og-study-01", family: 1, palette: 0 },
    { seed: "aleatory-og-study-02", family: 5, palette: 1 },
    { seed: "aleatory-og-study-03", family: 0, palette: 2 },
    { seed: "aleatory-og-study-04", family: 2, palette: 3 },
    { seed: "aleatory-og-study-05", family: 4, palette: 4 },
    { seed: "aleatory-og-study-06", family: 3, palette: 0 },
    { seed: "aleatory-og-study-07", family: 0, palette: 1 },
    { seed: "aleatory-og-study-08", family: 1, palette: 2 },
    { seed: "aleatory-og-study-09", family: 5, palette: 4 },
];

function renderTileUri(entry: (typeof OG_TILE_SEEDS)[number]): string {
    const svg = renderGenerativeSvg(hashSeed(entry.seed), {
        size: 160,
        family: entry.family,
        palette: OG_TILE_PALETTES[entry.palette],
        strokeScale: 1.35,
    });
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export default async function Image() {
    const mark = `data:image/svg+xml;base64,${Buffer.from(
        renderLogo({ size: 84, stroke: "#fafafa", label: "" }),
    ).toString("base64")}`;

    const tileUris = OG_TILE_SEEDS.map(renderTileUri);

    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                background: "#17191c",
                color: "#fafafa",
                padding: 56,
                gap: 48,
                fontFamily: "sans-serif",
                alignItems: "center",
                justifyContent: "space-between",
            }}
        >
            {/* Left column: brand mark, headline, subline */}
            <div
                style={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    width: 540,
                    height: 518,
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mark} width={84} height={84} alt="" />
                    <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: -0.5 }}>
                        {BRAND.name}
                    </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                    <div
                        style={{
                            fontSize: 54,
                            fontWeight: 700,
                            lineHeight: 1.06,
                            letterSpacing: -1.5,
                        }}
                    >
                        {HOME_COPY.hero.headline}
                    </div>
                    <div style={{ fontSize: 26, color: "#a1a1aa", lineHeight: 1.35 }}>
                        {HOME_COPY.hero.subline}
                    </div>
                </div>

                <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                    <div
                        style={{
                            width: 40,
                            height: 6,
                            borderRadius: 3,
                            background: "#fbbf24",
                        }}
                    />
                    <div
                        style={{
                            width: 40,
                            height: 6,
                            borderRadius: 3,
                            background: "#2dd4bf",
                        }}
                    />
                    <div style={{ fontSize: 20, color: "#a1a1aa", marginLeft: 8 }}>
                        aleatory.art
                    </div>
                </div>
            </div>

            {/* Right column: 3x3 grid of 9 Aleatory generative studies */}
            <div
                style={{
                    display: "flex",
                    flexWrap: "wrap",
                    width: 500,
                    height: 500,
                    gap: 10,
                }}
            >
                {tileUris.map((src, i) => (
                    <div
                        key={i}
                        style={{
                            display: "flex",
                            width: 160,
                            height: 160,
                            borderRadius: 10,
                            overflow: "hidden",
                            background: "#27272a",
                            border: "1px solid rgba(255,255,255,0.08)",
                        }}
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={src}
                            width={160}
                            height={160}
                            alt=""
                            style={{ objectFit: "cover", width: 160, height: 160 }}
                        />
                    </div>
                ))}
            </div>
        </div>,
        size,
    );
}
