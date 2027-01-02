import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { fetchGenuaryEntries } from "@/lib/genuary-chain";
import { getGenuaryNow, getRevealedPrompts } from "@/lib/genuary-store";
import { renderLogo } from "@/lib/logo";
import { isAddress } from "@/lib/tzkt";
import { shortAddress } from "@/lib/utils";
import { convertIpfsToGatewayUrl } from "@/utils/ipfs";

export const dynamic = "force-dynamic";

function resolveCoverTarget(url: string | undefined): string | null {
    if (!url) return null;
    if (url.startsWith("/api/img/")) {
        const cid = url.slice("/api/img/".length).split(/[/?#]/)[0];
        return convertIpfsToGatewayUrl(`ipfs://${cid}`) || null;
    }
    if (url.startsWith("https://")) return url;
    return null;
}

async function fetchCoverDataUri(url: string | undefined): Promise<string | null> {
    const target = resolveCoverTarget(url);
    if (!target) return null;
    try {
        const res = await fetch(target, { signal: AbortSignal.timeout(2_500) });
        if (!res.ok) return null;
        const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
        if (!type.startsWith("image/")) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return `data:${type};base64,${buf.toString("base64")}`;
    } catch {
        return null;
    }
}

export async function GET(_request: Request, { params }: { params: Promise<{ address: string }> }) {
    const { address } = await params;
    if (!isAddress(address)) {
        return new Response("Not found", { status: 404 });
    }

    const now = getGenuaryNow();
    const [snapshot, prompts] = await Promise.all([
        fetchGenuaryEntries().catch(() => ({ factories: [], entries: [], excluded: [] })),
        getRevealedPrompts(now),
    ]);

    const entry = snapshot.entries.find((e) => e.address === address);
    if (!entry) {
        return new Response("Not a Genuary entry", { status: 404 });
    }

    const promptTitle = prompts[entry.day]?.title;
    const coverUri = await fetchCoverDataUri(entry.coverUrl);
    const mark = `data:image/svg+xml;base64,${Buffer.from(
        renderLogo({ size: 52, stroke: "#fafafa", label: "" }),
    ).toString("base64")}`;

    const title = entry.name || shortAddress(address);

    const response = new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                background: "#17191c",
                color: "#fafafa",
                padding: 52,
                gap: 48,
                fontFamily: "sans-serif",
                alignItems: "center",
                justifyContent: "space-between",
            }}
        >
            <div
                style={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    flex: 1,
                    height: 526,
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mark} width={52} height={52} alt="" />
                    <div
                        style={{
                            display: "flex",
                            alignItems: "center",
                            background: "#ff6b47",
                            color: "#17191c",
                            padding: "8px 16px",
                            borderRadius: 999,
                            fontSize: 22,
                            fontWeight: 700,
                        }}
                    >
                        Genuary 2027 · Day {entry.day}
                    </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <div
                        style={{
                            fontSize: coverUri ? 48 : 58,
                            fontWeight: 700,
                            lineHeight: 1.08,
                            letterSpacing: -1,
                        }}
                    >
                        {title}
                    </div>
                    {promptTitle && (
                        <div style={{ fontSize: 26, color: "#a1a1aa", lineHeight: 1.3 }}>
                            {promptTitle}
                        </div>
                    )}
                </div>

                <div style={{ fontSize: 22, color: "#a1a1aa" }}>
                    {`${BRAND.name} · Fully on-chain on Tezos`}
                </div>
            </div>

            {coverUri && (
                <div
                    style={{
                        display: "flex",
                        width: 500,
                        height: 500,
                        borderRadius: 16,
                        overflow: "hidden",
                        border: "2px solid rgba(255,255,255,0.12)",
                        background: "#27272a",
                        flexShrink: 0,
                    }}
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={coverUri}
                        width={500}
                        height={500}
                        alt=""
                        style={{ objectFit: "cover", width: 500, height: 500 }}
                    />
                </div>
            )}
        </div>,
        { width: 1200, height: 630 },
    );

    response.headers.set(
        "Cache-Control",
        "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
    );
    return response;
}
