import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { BRIDGE_DONE } from "@/lib/bridge-content";
import { renderLogo } from "@/lib/logo";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = BRIDGE_DONE.shareLine;

export default async function Image() {
    const mark = `data:image/svg+xml;base64,${Buffer.from(
        renderLogo({ size: 128, stroke: "#fafafa", label: "" }),
    ).toString("base64")}`;
    const host = BRAND.url.replace(/^https?:\/\//, "").replace(/\/$/, "");

    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                background: "#16181c",
                color: "#fafafa",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                padding: "64px 72px",
                fontFamily: "system-ui, -apple-system, sans-serif",
            }}
        >
            <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mark} width={96} height={96} alt="" />
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <div
                        style={{
                            fontSize: 22,
                            fontWeight: 600,
                            letterSpacing: 3,
                            color: "#6084e9",
                            textTransform: "uppercase",
                        }}
                    >
                        THE BRIDGE
                    </div>
                    <div style={{ fontSize: 28, fontWeight: 600, color: "#e4e4e7" }}>
                        {BRAND.name}
                    </div>
                </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 960 }}>
                <div
                    style={{
                        fontSize: 76,
                        fontWeight: 700,
                        letterSpacing: -2,
                        lineHeight: 1.05,
                    }}
                >
                    {BRIDGE_DONE.title}
                </div>
                <div style={{ fontSize: 34, color: "#d4d4d8", lineHeight: 1.35 }}>
                    {BRIDGE_DONE.shareLine}
                </div>
            </div>

            <div style={{ fontSize: 24, color: "#a1a1aa" }}>{`${host}/bridge`}</div>
        </div>,
        size,
    );
}
