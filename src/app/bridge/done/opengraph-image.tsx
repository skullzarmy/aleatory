import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BRAND } from "@/lib/config";
import { BRIDGE_DONE } from "@/lib/bridge-content";
import { renderLogo } from "@/lib/logo";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = BRIDGE_DONE.shareLine;

export default async function Image() {
    const mark = `data:image/svg+xml;base64,${Buffer.from(
        renderLogo({ size: 60, stroke: "#fafafa", label: "" }),
    ).toString("base64")}`;
    const refPng = await readFile(join(process.cwd(), "public/bridge/ref/span-8.png"));
    const previewDataUri = `data:image/png;base64,${refPng.toString("base64")}`;
    const host = BRAND.url.replace(/^https?:\/\//, "").replace(/\/$/, "");

    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                background: "#16181c",
                color: "#fafafa",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "56px 64px",
                gap: 48,
                fontFamily: "system-ui, -apple-system, sans-serif",
            }}
        >
            <div
                style={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    height: "100%",
                    flex: 1,
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mark} width={60} height={60} alt="" />
                    <div style={{ fontSize: 28, fontWeight: 600, color: "#e4e4e7" }}>
                        {BRAND.name}
                    </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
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
                    <div
                        style={{
                            fontSize: 72,
                            fontWeight: 700,
                            letterSpacing: -2,
                            lineHeight: 1,
                        }}
                    >
                        {BRIDGE_DONE.title}
                    </div>
                    <div style={{ fontSize: 28, color: "#d4d4d8", lineHeight: 1.35 }}>
                        {BRIDGE_DONE.shareLine}
                    </div>
                </div>

                <div style={{ fontSize: 24, color: "#a1a1aa" }}>{`${host}/bridge`}</div>
            </div>

            <div
                style={{
                    display: "flex",
                    width: 440,
                    height: 440,
                    borderRadius: 16,
                    overflow: "hidden",
                    border: "2px solid #2e323c",
                    flexShrink: 0,
                }}
            >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewDataUri} width={440} height={440} alt="" />
            </div>
        </div>,
        size,
    );
}
