/** The month as one picture to share, at 1200 by 630. Laid out for satori, so every box is a flex box. */
import { BRAND } from "@/lib/config";
import { stampPile } from "@/lib/genuary-wrapped";
import type { WrappedStory } from "@/lib/genuary-wrapped-read";
import { renderLogo } from "@/lib/logo";

const PILE = { width: 540, height: 530 };
/** The facts the big line leaves unsaid, three at most. */
const ON_PICTURE = ["days", "streak", "favorite", "cup", "made", "collected"] as const;

const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

export function WrappedPicture({
    story,
}: {
    story: Pick<WrappedStory, "label" | "headline" | "month" | "facts">;
}) {
    const { label, headline, month } = story;
    const facts = ON_PICTURE.flatMap((key) => story.facts.filter((f) => f.key === key))
        .filter((f) => !headline?.saidBy.includes(f.key))
        .slice(0, 3);
    return (
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "#15171b",
                color: "#fafafa",
                padding: "50px 50px 50px 60px",
                fontFamily: "sans-serif",
            }}
        >
            <div
                style={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    width: 520,
                    height: "100%",
                }}
            >
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={dataUri(renderLogo({ size: 44, stroke: "#fafafa", label: "" }))}
                            width={44}
                            height={44}
                            alt=""
                        />
                        <div style={{ display: "flex", fontSize: 24, color: "#ff7a55" }}>
                            {`${BRAND.name} · Genuary 2027`}
                        </div>
                    </div>
                    <div
                        style={{
                            display: "flex",
                            fontSize: label.length > 24 ? 26 : 34,
                            fontWeight: 700,
                        }}
                    >
                        {label}
                    </div>
                </div>
                {headline && (
                    <div style={{ display: "flex", flexDirection: "column" }}>
                        <div
                            style={{
                                display: "flex",
                                fontSize: 184,
                                fontWeight: 700,
                                lineHeight: 0.9,
                                letterSpacing: -8,
                                color: "#ff7a55",
                            }}
                        >
                            {headline.figure}
                        </div>
                        <div
                            style={{
                                display: "flex",
                                fontSize: 37,
                                fontWeight: 700,
                                marginTop: 14,
                            }}
                        >
                            {headline.line}
                        </div>
                    </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {facts.map((f) => (
                        <div key={f.key} style={{ display: "flex", fontSize: 25, gap: 12 }}>
                            <span style={{ color: "#a1a1aa" }}>{f.label}</span>
                            <span style={{ fontWeight: 700 }}>{f.value}</span>
                        </div>
                    ))}
                </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={dataUri(stampPile(month.card, PILE.width, PILE.height))}
                width={PILE.width}
                height={PILE.height}
                alt=""
            />
        </div>
    );
}
