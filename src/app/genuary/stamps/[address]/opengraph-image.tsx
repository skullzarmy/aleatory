import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { renderSlot, renderStamp, tiltOf } from "@/lib/genuary-stamp-art";
import { readStampCard } from "@/lib/genuary-stamp-card";
import { resolveName } from "@/lib/identity";
import { renderLogo } from "@/lib/logo";
import { isAddress } from "@/lib/tzkt";
import { shortAddress } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A Genuary 2027 stamp card on Aleatory";

const COLUMNS = 11;
const CELL = { width: 98, height: 104 };
const STAMP = 86;
const SEAL = 48;

const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

export default async function Image({ params }: { params: Promise<{ address: string }> }) {
    const { address } = await params;
    if (!isAddress(address)) return new Response("Not found", { status: 404 });
    const [name, read] = await Promise.all([
        resolveName(address).catch(() => null),
        readStampCard(address).catch(() => null),
    ]);
    const days = read?.card.days ?? [];

    // One picture of the whole sheet, because satori lays out boxes and a seal
    // sits over its stamp's corner.
    const sheet = days
        .map((d, i) => {
            const x = (i % COLUMNS) * CELL.width;
            const y = Math.floor(i / COLUMNS) * CELL.height;
            const place = (svg: string, dx: number, size: number, tilt: number) =>
                `<g transform="rotate(${tilt} ${x + dx + size / 2} ${y + dx + size / 2})">${svg.replace(
                    "<svg ",
                    `<svg x="${x + dx}" y="${y + dx}" width="${size}" height="${size}" `,
                )}</g>`;
            const { day, made, collected } = d;
            const base = collected
                ? renderStamp({
                      kind: "collected",
                      day,
                      seed: collected.seed,
                      gold: collected.gold,
                  })
                : renderSlot({ day, tone: "waiting", sealed: made !== null });
            return [
                place(base, 2, STAMP, collected ? tiltOf(collected.seed, 2.2) : 0),
                made
                    ? place(
                          renderStamp({ kind: "made", day, seed: made.seed }),
                          STAMP - SEAL + 6,
                          SEAL,
                          tiltOf(made.seed, 14),
                      )
                    : "",
            ].join("");
        })
        .join("");
    const width = COLUMNS * CELL.width;
    const height = Math.ceil(days.length / COLUMNS) * CELL.height;
    const label = name ?? shortAddress(address);
    const stamps = read ? read.card.madeCount + read.card.collectedCount : 0;
    const gold = read?.card.goldCount ?? 0;

    return new ImageResponse(
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                background: "#15171b",
                color: "#fafafa",
                padding: "44px 60px",
                fontFamily: "sans-serif",
            }}
        >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={dataUri(renderLogo({ size: 52, stroke: "#fafafa", label: "" }))}
                        width={52}
                        height={52}
                        alt=""
                    />
                    <div style={{ display: "flex", fontSize: 40, fontWeight: 700 }}>{label}</div>
                </div>
                <div style={{ display: "flex", fontSize: 26, color: "#ff6b47", fontWeight: 700 }}>
                    {`${BRAND.name} · Genuary 2027`}
                </div>
            </div>
            {days.length > 0 && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={dataUri(
                        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${sheet}</svg>`,
                    )}
                    width={width}
                    height={height}
                    alt=""
                />
            )}
            <div style={{ display: "flex", fontSize: 28, color: "#d4d4d8" }}>
                {read
                    ? `${stamps} ${stamps === 1 ? "stamp" : "stamps"}${gold > 0 ? `, ${gold} gold` : ""}`
                    : "Genuary 2027 stamp card"}
            </div>
        </div>,
        size,
    );
}
