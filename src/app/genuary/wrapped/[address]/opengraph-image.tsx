import { ImageResponse } from "next/og";
import { WrappedPicture } from "@/components/genuary/WrappedPicture";
import { isWrappedOpen } from "@/lib/genuary-cup-visibility";
import { stillsAsData } from "@/lib/genuary-stills";
import { spread, wallRows } from "@/lib/genuary-wall";
import { readWrapped } from "@/lib/genuary-wrapped-read";
import { isAddress } from "@/lib/tzkt";

export const dynamic = "force-dynamic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A wallet's Genuary 2027 on Aleatory, in the art it made and collected";

const MOST = 12;

export default async function Image({ params }: { params: Promise<{ address: string }> }) {
    const { address } = await params;
    if (!isAddress(address) || !isWrappedOpen()) return new Response("Not found", { status: 404 });
    const story = await readWrapped(address).catch(() => null);
    if (!story) return new Response("Try again shortly", { status: 503 });
    const urls = spread([...new Set(story.wall.flatMap((p) => p.imageUrl ?? []))], MOST);
    const rows = wallRows(urls, size.width / size.height);
    const widest = Math.min(...rows.map((r) => r.length));
    const stills = await stillsAsData(urls, {
        width: size.width / Math.max(1, widest),
        height: size.height / Math.max(1, rows.length),
    });
    return new ImageResponse(<WrappedPicture story={story} stills={stills} />, size);
}
