/** The month as one picture to share, at 1200 by 630. Laid out for satori, so every box is a flex box. */
import { BRAND } from "@/lib/config";
import { wallRows } from "@/lib/genuary-wall";
import type { WrappedStory } from "@/lib/genuary-wrapped-read";
import { renderLogo } from "@/lib/logo";

const SIZE = { width: 1200, height: 630 };

const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

export function WrappedPicture({
    story: { label, best },
    stills,
}: {
    story: Pick<WrappedStory, "label" | "best">;
    /** The art as data URIs, edge to edge behind the words. */
    stills: readonly string[];
}) {
    const rows = wallRows(stills, SIZE.width / SIZE.height);
    const line = best ?? "";
    return (
        <div
            style={{
                ...SIZE,
                display: "flex",
                flexDirection: "column",
                background: "#15171b",
                color: "#fff",
                fontFamily: "sans-serif",
            }}
        >
            <div
                style={{
                    ...SIZE,
                    display: "flex",
                    flexDirection: "column",
                    position: "absolute",
                    top: 0,
                    left: 0,
                }}
            >
                {rows.map((row, r) => (
                    <div key={r} style={{ display: "flex", height: SIZE.height / rows.length }}>
                        {row.map((src, i) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                key={i}
                                src={src}
                                alt=""
                                width={SIZE.width / row.length}
                                height={SIZE.height / rows.length}
                                style={{ objectFit: "cover" }}
                            />
                        ))}
                    </div>
                ))}
            </div>
            <div
                style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    display: "flex",
                    flexDirection: "column",
                    padding: "30px 48px 34px",
                    background: "rgba(12, 13, 16, 0.9)",
                }}
            >
                <div style={{ display: "flex", fontSize: label.length > 24 ? 26 : 34 }}>
                    {label}
                </div>
                <div
                    style={{
                        display: "flex",
                        fontSize: line.length > 34 ? 50 : 72,
                        // The one font a picture is drawn in has no bold, so a stroke makes it.
                        WebkitTextStroke: "3px #fff",
                        lineHeight: 1.05,
                        letterSpacing: -1,
                        marginTop: 6,
                    }}
                >
                    {line}
                </div>
                <div
                    style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 14,
                        marginTop: 18,
                        fontSize: 26,
                        color: "#ff7a55",
                    }}
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={dataUri(renderLogo({ size: 36, stroke: "#fafafa", label: "" }))}
                        width={36}
                        height={36}
                        alt=""
                    />
                    {`${BRAND.name} · Genuary 2027`}
                </div>
            </div>
        </div>
    );
}
