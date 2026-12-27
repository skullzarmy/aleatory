import { ImageResponse } from "next/og";
import { WrappedPicture } from "@/components/genuary/WrappedPicture";
import { isWrappedOpen } from "@/lib/genuary-cup-visibility";
import { readWrapped } from "@/lib/genuary-wrapped-read";
import { isAddress } from "@/lib/tzkt";

export const dynamic = "force-dynamic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A wallet's Genuary 2027 on Aleatory, in stamps and numbers";

export default async function Image({ params }: { params: Promise<{ address: string }> }) {
    const { address } = await params;
    if (!isAddress(address) || !isWrappedOpen()) return new Response("Not found", { status: 404 });
    const story = await readWrapped(address).catch(() => null);
    if (!story) return new Response("Try again shortly", { status: 503 });
    return new ImageResponse(<WrappedPicture story={story} />, size);
}
