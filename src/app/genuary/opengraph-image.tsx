import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { GENUARY } from "@/lib/genuary";
import { renderLogo } from "@/lib/logo";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = GENUARY.meta.ogAlt;

export default function Image() {
    // Inlined as a data URI: satori renders this card and cannot fetch.
    const mark = `data:image/svg+xml;base64,${Buffer.from(
        renderLogo({ size: 84, stroke: "#fafafa", label: "" }),
    ).toString("base64")}`;

    const host = BRAND.url.replace(/^https?:\/\//, "").replace(/\/$/, "");

    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                background: "#17191c",
                color: "#fafafa",
                fontFamily: "sans-serif",
            }}
        >
            <div
                style={{
                    width: 14,
                    height: "100%",
                    background: "#3c67dd",
                    flexShrink: 0,
                }}
            />
            <div
                style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    padding: "64px 72px",
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mark} width={84} height={84} alt="" />
                    <div style={{ fontSize: 34, fontWeight: 600, color: "#d4d4d8" }}>
                        {BRAND.name}
                    </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                    <div
                        style={{
                            fontSize: 92,
                            fontWeight: 700,
                            letterSpacing: -2,
                            lineHeight: 1.02,
                        }}
                    >
                        {GENUARY.meta.title}
                    </div>
                    <div style={{ fontSize: 36, color: "#d4d4d8", maxWidth: 960 }}>
                        {GENUARY.meta.ogTagline}
                    </div>
                    <div style={{ display: "flex", gap: 14, marginTop: 8 }}>
                        {GENUARY.howToEnter.exampleTags.map((tag) => (
                            <div
                                key={tag}
                                style={{
                                    display: "flex",
                                    background: "#203777",
                                    color: "#dae4fd",
                                    fontSize: 26,
                                    fontWeight: 600,
                                    padding: "8px 18px",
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
                        fontSize: 26,
                        color: "#a1a1aa",
                    }}
                >
                    <div>{GENUARY.meta.ogFooter}</div>
                    <div>{`${host}${GENUARY.route}`}</div>
                </div>
            </div>
        </div>,
        size,
    );
}
