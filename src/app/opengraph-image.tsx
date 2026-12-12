import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { fetchRecentFeed } from "@/lib/feed";
import { hashSeed, renderGenerativeSvg, ART_PALETTE_ALEA_CSS } from "@/lib/genuary-art";
import { HOME_COPY } from "@/lib/home";
import { renderLogo } from "@/lib/logo";
import { convertIpfsToGatewayUrl } from "@/utils/ipfs";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = HOME_COPY.meta.title;
export const revalidate = 3600;

function resolveServerImageUrl(url: string): string | null {
    if (url.startsWith("/api/img/")) {
        const cid = url.slice("/api/img/".length).split(/[/?#]/)[0];
        const gateway = convertIpfsToGatewayUrl(`ipfs://${cid}`);
        return gateway || null;
    }
    if (url.startsWith("https://")) return url;
    return null;
}

async function fetchDataUri(url: string): Promise<string | null> {
    const target = resolveServerImageUrl(url);
    if (!target) return null;
    try {
        const res = await fetch(target, { signal: AbortSignal.timeout(3500) });
        if (!res.ok) return null;
        const type = res.headers.get("content-type") || "image/png";
        if (!type.startsWith("image/")) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return `data:${type};base64,${buf.toString("base64")}`;
    } catch {
        return null;
    }
}

function fallbackTileUri(index: number): string {
    const svg = renderGenerativeSvg(hashSeed(`aleatory-og-tile-${index}`), {
        size: 180,
        family: (index % 4) as 0 | 1 | 2 | 3,
        palette: ART_PALETTE_ALEA_CSS,
    });
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export default async function Image() {
    const mark = `data:image/svg+xml;base64,${Buffer.from(
        renderLogo({ size: 84, stroke: "#fafafa", label: "" }),
    ).toString("base64")}`;

    let tileUris: string[] = [];
    try {
        const feed = await fetchRecentFeed(24);
        const candidates: string[] = [];
        const seen = new Set<string>();
        for (const p of feed.pieces) {
            if (!p.pending && p.imageUrl && !seen.has(p.imageUrl)) {
                seen.add(p.imageUrl);
                candidates.push(p.imageUrl);
                if (candidates.length >= 12) break;
            }
        }
        const fetched = await Promise.all(candidates.map((u) => fetchDataUri(u)));
        tileUris = fetched.filter((u): u is string => Boolean(u)).slice(0, 9);
    } catch {
        tileUris = [];
    }

    while (tileUris.length < 9) {
        tileUris.push(fallbackTileUri(tileUris.length));
    }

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
            {/* Left column: brand mark, headline, tagline */}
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

            {/* Right column: 3x3 grid of 9 recent piece covers */}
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
