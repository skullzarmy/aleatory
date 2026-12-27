/** Stills small enough to draw a share picture from. Server only. */
import sharp from "sharp";
import { siteUrl } from "./config";

/** How long one still gets. The picture goes out with the ones that made it. */
const STILL_MS = 6_000;

/**
 * Each still as a JPEG data URI no larger than `width` by `height`, without the
 * ones that did not arrive. They come through our own image route, which the
 * CDN answers for anything a page has shown.
 */
export async function stillsAsData(
    urls: readonly string[],
    { width, height }: { width: number; height: number },
): Promise<string[]> {
    const read = await Promise.all(
        urls.map(async (url) => {
            try {
                const res = await fetch(new URL(url, siteUrl()), {
                    signal: AbortSignal.timeout(STILL_MS),
                });
                if (!res.ok) return null;
                const jpeg = await sharp(Buffer.from(await res.arrayBuffer()))
                    .resize(Math.ceil(width), Math.ceil(height), { fit: "cover" })
                    .flatten({ background: "#15171b" })
                    .jpeg({ quality: 82 })
                    .toBuffer();
                return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
            } catch {
                return null;
            }
        }),
    );
    return read.filter((s) => s !== null);
}
