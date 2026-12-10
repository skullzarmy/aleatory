import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { GENUARY, formatTotalPoolLine } from "@/lib/genuary";
import { hashSeed, renderOgGenerativeSvg } from "@/lib/genuary-art";
import { renderLogo } from "@/lib/logo";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = GENUARY.meta.ogAlt;

export default function Image() {
    // Inlined as data URIs: satori renders this card and cannot fetch.
    const mark = `data:image/svg+xml;base64,${Buffer.from(
        renderLogo({ size: 68, stroke: "#fafafa", label: "" }),
    ).toString("base64")}`;

    const backdrop = `data:image/svg+xml;base64,${Buffer.from(
        renderOgGenerativeSvg(hashSeed("aleatory-genuary-2027-og")),
    ).toString("base64")}`;

    const host = BRAND.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const totalPoolLine = formatTotalPoolLine();

    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                position: "relative",
                background: "#17181c",
                color: "#fafafa",
                fontFamily: "sans-serif",
                overflow: "hidden",
            }}
        >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={backdrop}
                width={1200}
                height={630}
                alt=""
                style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630 }}
            />

            <div
                style={{
                    width: 12,
                    height: "100%",
                    background: "#ff6b47",
                    flexShrink: 0,
                    position: "relative",
                }}
            />

            <div
                style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    padding: "56px 68px",
                    position: "relative",
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mark} width={68} height={68} alt="" />
                    <div style={{ fontSize: 30, fontWeight: 600, color: "#e4e4e7" }}>
                        {BRAND.name}
                    </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 740 }}>
                    <div
                        style={{
                            fontSize: 22,
                            fontWeight: 600,
                            letterSpacing: 3,
                            color: "#ff6b47",
                            textTransform: "uppercase",
                        }}
                    >
                        {GENUARY.hero.startLabel}
                    </div>

                    <div
                        style={{
                            display: "flex",
                            alignItems: "baseline",
                            gap: 24,
                            fontSize: 108,
                            fontWeight: 700,
                            letterSpacing: -4,
                            lineHeight: 0.95,
                        }}
                    >
                        <span>{GENUARY.hero.displayWord}</span>
                        <span style={{ color: "#ff6b47" }}>{GENUARY.hero.displayYear}</span>
                    </div>

                    <div style={{ fontSize: 28, color: "#d4d4d8", marginTop: 4 }}>
                        {GENUARY.meta.ogTagline}
                    </div>

                    {totalPoolLine && (
                        <div
                            style={{
                                fontSize: 32,
                                fontWeight: 700,
                                color: "#ffffff",
                                letterSpacing: -0.5,
                            }}
                        >
                            {totalPoolLine}
                        </div>
                    )}

                    <div style={{ display: "flex", gap: 14, marginTop: 8 }}>
                        {GENUARY.howToEnter.exampleTags.map((tag) => (
                            <div
                                key={tag}
                                style={{
                                    display: "flex",
                                    background: "#202328",
                                    border: "1px solid #3f4450",
                                    color: "#f4f4f5",
                                    fontSize: 26,
                                    fontWeight: 700,
                                    padding: "8px 20px",
                                    borderRadius: 8,
                                }}
                            >
                                {`#${tag}`}
                            </div>
                        ))}
                    </div>
                </div>

                <div
                    style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: 24,
                        color: "#a1a1aa",
                    }}
                >
                    <div>{GENUARY.meta.ogFooter}</div>
                    <div style={{ color: "#e4e4e7" }}>{`${host}${GENUARY.route}`}</div>
                </div>
            </div>
        </div>,
        size,
    );
}
