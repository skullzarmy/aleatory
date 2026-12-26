"use client";

import { renderSlot, renderStamp, tiltOf } from "@/lib/genuary-stamp-art";

const ART = "block [&>svg]:block [&>svg]:h-auto [&>svg]:w-full";

/**
 * One stamp's drawing. A client component so a sheet of 62 sends its seeds to
 * the browser and not a second copy of every drawing. The markup is ours: a
 * seed only ever reaches it as a hash.
 */
export function StampArt({
    tilt = 0,
    className = "w-full",
    ...spec
}: Parameters<typeof renderStamp>[0] & {
    /** Most degrees it may sit off straight, as a stamp put down by hand does. */
    tilt?: number;
    className?: string;
}) {
    return (
        <span
            aria-hidden
            className={`${ART} ${spec.gold ? "stamp-sheen" : ""} ${className}`}
            style={tilt ? { rotate: `${tiltOf(spec.seed, tilt)}deg` } : undefined}
            dangerouslySetInnerHTML={{ __html: renderStamp(spec) }}
        />
    );
}

/** A day still waiting for its stamp. */
export function StampSlot({
    className = "w-full",
    ...slot
}: Parameters<typeof renderSlot>[0] & { className?: string }) {
    return (
        <span
            aria-hidden
            className={`${ART} ${className}`}
            dangerouslySetInnerHTML={{ __html: renderSlot(slot) }}
        />
    );
}
